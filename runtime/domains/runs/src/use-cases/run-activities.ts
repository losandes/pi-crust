/**
 * The driver: fold a context through an ordered list of Work Units.
 *
 * A Unit is one Activity, or a whole concurrent Stage. The fold does not
 * branch on which: it runs the Unit's activities, composes whatever they produced
 * into the context, and then gates. Everything that distinguishes serial from
 * concurrent was decided when the Units were built.
 *
 * Every activity goes through `skipIfDone`, so `--resume` works on every workflow
 * built this way without any workflow knowing resume exists.
 *
 * It does NOT call `finish`. The workflow does, because a workflow may have an
 * acceptance criterion of its own on top of the activities' — and `finish` must be
 * called exactly once, by whoever owns the run.
 */

import {
  errorMessage,
  safeParseSettlement,
} from '@polyn/pi-crust-core/typedefs'
import type {
  TActivity,
  TActivityContext,
  TActivityRun,
  TActivityRunHandle,
  TActivityRunStatus,
  TEnvelopeBase,
  TRun,
  TUnit,
  TUpstream,
} from '../../../../lib/contracts'
import {
  activityRunParams,
  activitySuccession,
  regressionOf,
  TRUST_DEFAULT,
  violationsOf,
  WARNING_EVENT,
  warningPayload,
} from '../../../../lib/contracts'
import type { TRegressionRecord } from '../../../gates'
import { regressionVerdict } from '../../../gates'
import { observationsIn, touchedBy, unexpectedWarnings } from '../../../policy'
import type { TAttemptLedger } from './attempts'
import {
  attemptLedger,
  downstreamCause,
  FIRST_ATTEMPT,
  gateCause,
  regressionCause,
  taskCause,
} from './attempts'
import { changeTasks, noteUnverified } from './change-tasks'
import { commitActivity } from './deliver'
import type { TReturnKind } from './going-back'
import { recordNoReturn, recordReturn } from './going-back'
import type { TGateReason } from './human-gate'
import {
  blockingQuestions,
  gateReason,
  selfAnswered,
  writeDecisionRequest,
} from './human-gate'
import type { TMoments, TMomentVerdict } from './moment-tasks'
import { destinationOf } from './moment-tasks'
import { isReplayedActivityRunId, skipIfDone } from './resume'

/**
 * Record a status change, and persist it unless the row is a replay.
 *
 * A replayed row exists only in memory: it has no seq, no timestamps, and
 * the trace already holds the real row it stands for. Inserting it writes a
 * second row for one Activity — which is what put a phantom `build` in the
 * visualizer's queued lane (no `started_at`) while the run appeared to do
 * nothing — and corrupts the completed set the next resume reads.
 */
const settleStatus = (
  run: TRun,
  activityRunId: string,
  status: TActivityRunStatus,
): void => {
  const updated = run.updateActivityRun(activityRunId, { status })
  if (!isReplayedActivityRunId(run.runId, activityRunId)) {
    run.tracer.activityRunUpsert(updated)
  }
}

/** The activityRun row a gate event should hang off, best effort. */
const activityRunFor = (
  run: TRun,
  stepName: string,
): TActivityRun | undefined =>
  run
    .activityRuns()
    .findLast((activityRun) => activityRun.params.name === stepName)

const handleIdOf = (run: TRun, stepName: string): string =>
  activityRunFor(run, stepName)?.activity_run_id ?? ''

/**
 * The engineer activityRun every chain opens with: the ask, on the record.
 *
 * Skippable like any other activityRun, so a resumed run does not re-record a request
 * it already has.
 */
export const recordRequest = (
  run: TRun,
  prompt: string,
  extra: Readonly<Record<string, unknown>> = {},
  onRecorded: (handle: TActivityRunHandle) => void = () => undefined,
): Promise<void> =>
  skipIfDone(
    run,
    activityRunParams({
      name: 'request',
      kind: 'engineer',
      owner: run.engineer,
      description: 'Capture the incoming ask',
    }),
    (handle) => {
      handle.log({ input: prompt, ...extra })
      onRecorded(handle)
    },
    () => Promise.resolve(undefined),
  )

/** A run that stopped for a person, and what it is waiting on. */
export type TWaiting = Readonly<{ reason: TGateReason; path: string }>

/** One Activity's result, named, so a composed context keeps its provenance. */
type TRan = Readonly<{
  activity: TActivity
  result: Awaited<ReturnType<TActivity['execute']>>
}>

/**
 * Run every Activity in a Unit, concurrently when the Stage claimed it.
 *
 * `allSettled`, not `all`. Siblings are already running by the time one of
 * them fails, and they cannot be recalled — an agent killed mid-write leaves
 * the tree in a state nobody declared. `all` would reject on the first
 * failure and throw away the results of Activities that had already
 * finished, which is both a lie about what happened and a loss of work the
 * run paid for.
 *
 * So everything is allowed to settle, what succeeded is kept, and the
 * failures are re-raised together with the count of what survived. A run
 * still dies on a failed Activity, exactly as it does serially; the
 * difference is that the trace says which of the Stage completed first.
 */
/**
 * One Activity Run, and the attempt it spends.
 *
 * The attempt is spent inside the body, so a replay spends nothing: a resume
 * past an answered gate is a person's decision, not the run deciding to try
 * again. `cause` is what the exhaustion report will say the budget went on —
 * one number explains nothing when a developer is asked why a chain stopped.
 */
const runStep = (
  run: TRun,
  unit: TUnit,
  ctx: TActivityContext,
  activity: TActivity,
  ledger: TAttemptLedger,
  params: Readonly<{
    cause: string
    feedback: readonly string[]
    rejection?: TActivityContext['rejection']
    moments?: TMoments
  }>,
): Promise<TRan> => {
  /*
   * Each Activity is told who else is running, and never itself. Permission
   * enforcement uses it to attribute a write by the path it landed on rather
   * than by the window it landed in.
   */
  const { rejection } = params
  const given: TActivityContext = {
    ...ctx,
    ...(rejection !== undefined &&
    rejection.kind !== 'acceptance' &&
    rejection.activity === activity.name
      ? { rejection }
      : {}),
    cohort:
      unit.strategy === 'concurrent'
        ? unit.activities
            .filter((other) => other.name !== activity.name)
            .map((other) => other.name)
        : [],
    feedback: params.feedback,
  }

  return skipIfDone(
    run,
    activity.params,
    (handle) => {
      ledger.spend(activity.instance, params.cause)
      if (params.moments !== undefined) {
        run.tracer.event({
          run_id: run.runId,
          activity_run_id: handle.activityRun.activity_run_id,
          type: 'log',
          name: 'chain_run',
          payload: {
            activity_run_id: handle.activityRun.activity_run_id,
            instance: activity.instance,
          },
        })
      }
      return activity.execute(given, handle)
    },
    () => activity.replay(given),
  ).then((result) => ({ activity, result }))
}

const runUnit = async (
  run: TRun,
  unit: TUnit,
  ctx: TActivityContext,
  params: Readonly<{
    ledger: TAttemptLedger
    cause: string
    rejection?: TActivityContext['rejection']
    moments?: TMoments
    pending?: ReadonlyMap<
      string,
      Readonly<{ cause: string; violations: readonly string[] }>
    >
  }>,
): Promise<readonly TRan[]> => {
  const one = (activity: TActivity): Promise<TRan> =>
    runStep(run, unit, ctx, activity, params.ledger, {
      cause: params.pending?.get(activity.instance)?.cause ?? params.cause,
      ...(params.rejection === undefined
        ? {}
        : { rejection: params.rejection }),
      feedback: [
        ...ctx.feedback,
        ...(params.pending?.get(activity.instance)?.violations ?? []),
      ],
      ...(params.moments === undefined ? {} : { moments: params.moments }),
    })

  if (unit.strategy !== 'concurrent') {
    return await unit.activities.reduce<Promise<readonly TRan[]>>(
      async (sofar, activity) => [...(await sofar), await one(activity)],
      Promise.resolve([]),
    )
  }

  const settled = await Promise.allSettled(unit.activities.map(one))
  const failures = settled.flatMap((outcome) =>
    outcome.status === 'rejected' ? [outcome.reason] : [],
  )
  const done = settled.flatMap((outcome) =>
    outcome.status === 'fulfilled' ? [outcome.value] : [],
  )
  if (failures.length > 0) {
    throw new Error(
      `stage '${unit.stage}' lost ${failures.length} of ${unit.activities.length} ` +
        `activities; ${done.length} completed first and are in the trace:\n` +
        failures.map((reason) => `  - ${errorMessage(reason)}`).join('\n'),
    )
  }

  return done
}

/**
 * Judge one Activity's gates, recording every one of them.
 *
 * At the Unit boundary, before evaluating repository tasks over the round.
 *
 * `gate.check`'s third argument is what this Activity Run was OBSERVED to
 * change — `touchedBy`, the same `enforcePermissions`/`snapshotTree`
 * before-and-after diff `paths_touched` already traces, aggregated across
 * every attempt this instance spent. It is never the envelope's own claim:
 * feeding a gate its claim back as the "observation" it is supposed to
 * check the claim against makes every claim unconditionally true, which is
 * the exact failure `diff_matches_claims` exists to catch.
 */
export const judgeGates = (
  run: TRun,
  activity: TActivity,
  envelope: TEnvelopeBase,
): readonly string[] => {
  const activityRun = activityRunFor(run, activity.instance)
  if (activityRun === undefined) {
    return []
  }

  return activity.gates.flatMap((gate) => {
    const report = gate.check(envelope, run, touchedBy(run, activity.instance))
    const found = violationsOf(report)
    run.tracer.gateRow(activityRun, gate.name, report)
    run.tracer.event({
      run_id: run.runId,
      activity_run_id: activityRun.activity_run_id,
      type: found.length > 0 ? 'gate_fail' : 'gate_pass',
      name: gate.name,
      payload: { violations: found, checks: report.checks },
    })
    run.console.gateResult(gate.name, report)

    return found
  })
}

const ensureRetry =
  (run: TRun, ledger: TAttemptLedger) =>
  (activity: TActivity, violations: readonly string[]): void => {
    const refusal = ledger.refusal(
      activity.instance,
      activity.attempts,
      gateCause(violations),
    )
    if (refusal === undefined) return
    const standing = activityRunFor(run, activity.instance)
    if (standing !== undefined)
      settleStatus(run, standing.activity_run_id, 'fail')
    throw new Error(refusal.account)
  }

const retry =
  (
    params: Readonly<{
      run: TRun
      unit: TUnit
      ctx: TActivityContext
      ledger: TAttemptLedger
      moments: TMoments | undefined
      rejection?: TActivityContext['rejection']
    }>,
  ) =>
  (activity: TActivity, violations: readonly string[]): Promise<TRan> => {
    const { run, unit, ctx, ledger, moments } = params
    const standing = activityRunFor(run, activity.instance)
    if (standing !== undefined)
      settleStatus(run, standing.activity_run_id, 'superseded')
    run.console.note(
      `${activity.instance}: ${violations.length} gate violation(s) — running it again ` +
        `(attempt ${ledger.spent(activity.instance) + 1} of ${activity.attempts})`,
    )
    return runStep(run, unit, ctx, activity, ledger, {
      cause: gateCause(violations),
      feedback: violations,
      ...(params.rejection === undefined
        ? {}
        : { rejection: params.rejection }),
      ...(moments === undefined ? {} : { moments }),
    })
  }

/**
 * Gate every Activity the Unit ran, re-running what did not hold.
 *
 * A failing gate feeds its violations back to the Activity it gates, which
 * runs AGAIN — a new Activity Run, with its own row, spending one of the
 * instance's attempts. It used to be a counter on the existing row, which
 * is why a budget counting Activity Runs would have missed gate failures
 * entirely: the case it most obviously governs.
 *
 * An Activity whose gates hold and which declares `commit: true` commits its
 * own change here, in the words its envelope carried.
 */
const settleGates = (
  params: Readonly<{
    run: TRun
    unit: TUnit
    ctx: TActivityContext
    ran: readonly TRan[]
    ledger: TAttemptLedger
    trust: number
    hasSuccessor: boolean
    approvedAskers: readonly string[]
    rejection?: TActivityContext['rejection']
    moments?: TMoments
  }>,
): Promise<readonly TRan[]> => {
  const { run, unit, ctx, ran, ledger, trust, hasSuccessor } = params
  const judge = (entry: TRan) => {
    const envelope = entry.result.previous
    const waiting = gateReason({
      activity: entry.activity.name,
      envelope,
      approvedAskers: params.approvedAskers,
      hasSuccessor,
      trust,
    })
    const escalated = waiting?.kind === 'escalated'
    const eligible =
      !escalated && envelope !== undefined && entry.activity.gates.length > 0
    return {
      entry,
      escalated,
      envelope: eligible ? envelope : undefined,
      violations: eligible ? judgeGates(run, entry.activity, envelope) : [],
    }
  }
  const accept = (
    entry: TRan,
    envelope: TEnvelopeBase | undefined,
    unmatched: readonly string[],
  ) => {
    noteUnverified(run, unit.stage)(entry.activity.instance, unmatched)
    if (envelope !== undefined && entry.activity.commit) {
      /*
       * Settled, not called. `commitActivity` already contains the commit
       * git refused; this contains everything AROUND it — the
       * observed-paths lookup and the two trace writes, either of which
       * can throw on a locked database. A commit is the last thing that
       * should be able to end a chain whose gates have just passed, and
       * "whatever failed in there" is the only rule that stays true as
       * the inside of it changes.
       */
      const committed = safeParseSettlement(() =>
        commitActivity(
          run,
          entry.activity.instance,
          handleIdOf(run, entry.activity.instance),
          envelope,
          unit.stage,
        ),
      )
      if (committed.status === 'error') {
        run.console.note(
          `${entry.activity.instance}: commit step failed — ` +
            `${errorMessage(committed.error).split('\n')[0] ?? ''} ` +
            '(the work is in the tree; nothing was staged back)',
        )
      }
    }
  }

  const settleRound = async (
    round: readonly TRan[],
  ): Promise<readonly TRan[]> => {
    const judged = round.map(judge)
    const tasks = await changeTasks(run)(
      judged
        .filter(({ escalated }) => !escalated)
        .map(({ entry }) => entry.activity),
    )
    const settled = judged.map(({ entry, envelope, violations }) => {
      const task = tasks.get(entry.activity.instance)
      const combined = [...violations, ...(task?.violations ?? [])]
      if (combined.length === 0) accept(entry, envelope, task?.unmatched ?? [])
      else ensureRetry(run, ledger)(entry.activity, combined)
      return { entry, violations: combined }
    })
    const pending = settled.filter(({ violations }) => violations.length > 0)
    if (pending.length === 0) return round
    const retried = await pending.reduce<Promise<readonly TRan[]>>(
      async (prior, { entry, violations }) => [
        ...(await prior),
        await retry({
          run,
          unit,
          ctx,
          ledger,
          moments: params.moments,
          ...(params.rejection === undefined
            ? {}
            : { rejection: params.rejection }),
        })(entry.activity, violations),
      ],
      Promise.resolve([]),
    )
    const replacements = new Map(
      (await settleRound(retried)).map((entry) => [
        entry.activity.instance,
        entry,
      ]),
    )
    return round.map(
      (entry) => replacements.get(entry.activity.instance) ?? entry,
    )
  }

  return settleRound(ran)
}

/**
 * Say what the run is not going to do, and why, before it stops.
 *
 * A run that halts leaves every Activity after it with no record at all,
 * which on the trace is indistinguishable from a Lifecycle that never had
 * those Activities. The difference is the whole question a reader has:
 * `blocked` says the work is still owed and a person is holding it,
 * `cancelled` says it is not coming.
 *
 * Recorded as an event rather than as activityRun rows, because an activity run row claims
 * something was started and these were not.
 */
const recordUnreached = (
  run: TRun,
  remaining: readonly TUnit[],
  status: 'blocked' | 'cancelled',
  because: string,
): void => {
  const names = remaining.flatMap((unit) =>
    unit.activities.map((activity) => activity.name),
  )
  if (names.length === 0) {
    return
  }
  run.tracer.event({
    run_id: run.runId,
    activity_run_id: '',
    type: 'log',
    name: `activities_${status}`,
    payload: { activities: names, status, because },
  })
}

/**
 * Say what changed during this Unit that nobody accounted for.
 *
 * At the Unit boundary rather than inside the agent call, for two reasons: a
 * concurrent Stage must raise ONE warning rather than one per sibling saying
 * the same thing about the same path, and only the driver knows the Stage.
 *
 * It is a warning and not a gate. A gate stops the run and asks, which is
 * right for a question only a person can answer about the work and wrong
 * here: the overwhelmingly common cause is a developer typing in their own
 * repository, which is a supported way to work rather than an incident. A run
 * that halted every time somebody saved a file would be unusable in the tree
 * they are actually in.
 *
 * So it spends no attempt, opens no gate, and fails nothing. It is recorded,
 * and the surfaces that report a run read it back at the end.
 */
const noteUnexpectedChanges = (
  run: TRun,
  unit: TUnit,
  ran: readonly TRan[],
): void => {
  const instances = new Set(ran.map((one) => one.activity.instance))
  const warnings = unexpectedWarnings({
    stage: unit.stage,
    concurrent: unit.strategy === 'concurrent',
    observations: observationsIn(run).filter((observed) =>
      instances.has(observed.activity),
    ),
  })
  for (const warning of warnings) {
    run.console.note(
      `${warning.paths.length} unexpected change(s) during ` +
        `'${warning.stage}' — pi-crust cannot tell whose they are, and ` +
        'changed nothing back',
    )
    run.tracer.event({
      run_id: run.runId,
      activity_run_id: warning.activityRunIds[0] ?? '',
      type: 'log',
      name: WARNING_EVENT,
      payload: warningPayload(warning),
    })
  }
}

/**
 * Report upstream Activities that disagree, rather than quietly picking one.
 *
 * Two Activities in one Stage can accept and reject the same work — that is
 * the normal case for a reviewer and a code-reviewer, and it is the whole
 * reason for running both. Merging them into a single verdict would discard
 * the disagreement, which is the finding. The composed context carries both
 * and the disagreement is said out loud.
 */
const noteDisagreement = (
  run: TRun,
  unit: TUnit,
  ran: readonly TRan[],
): void => {
  const accepted = ran.filter((one) => one.result.accepted)
  if (
    ran.length < 2 ||
    accepted.length === 0 ||
    accepted.length === ran.length
  ) {
    return
  }
  const split = ran
    .map(
      (one) =>
        `${one.activity.name} ${one.result.accepted ? 'accepted' : 'rejected'}`,
    )
    .join(', ')
  run.console.note(`'${unit.stage}' disagreed with itself: ${split}`)
  run.tracer.event({
    run_id: run.runId,
    activity_run_id: '',
    type: 'log',
    name: 'stage_disagreement',
    payload: { stage: unit.stage, outcomes: split },
  })
}

/**
 * Everything the driver needs, as one object.
 *
 * It was six positional parameters and had earned the four-param rule twice
 * over; the ledger would have been the seventh. The ledger is explicit
 * rather than minted here because the revise loop spends from the SAME
 * budget — one ceiling means one ledger for the whole run.
 */
export type TTasksBlocked = Readonly<{
  moment: 'deliver' | 'before'
  tasks: readonly string[]
  reason: string
}>

export type TRunUnitsParams = Readonly<{
  rejection?: TActivityContext['rejection']
  moments?: TMoments
  onTasksBlocked?: (blocked: TTasksBlocked) => void
  run: TRun
  units: readonly TUnit[]
  start: TActivityContext
  approvedAskers?: readonly string[]
  onWaiting?: (waiting: TWaiting) => void
  /** Work following this nested fold, such as the reviser's reviewers. */
  hasSuccessor?: boolean
  trust?: number
  ledger?: TAttemptLedger
  /** why this execution runs; gate retries supply their own cause */
  cause?: string
  /** settle a segment before the next Unit, without losing regression history */
  afterUnit?: (
    ctx: TActivityContext,
    at: number,
  ) => Promise<
    Readonly<{
      ctx: TActivityContext
      stopReason?: string
      /** how the Units after a stop are recorded; a waiting stop is `blocked` */
      stopStatus?: 'blocked' | 'cancelled'
    }>
  >
}>

export const runUnits = (
  params: TRunUnitsParams,
): Promise<TActivityContext> => {
  const { run, units, start } = params
  const carriedInitially = new Set(start.upstream.map((one) => one.activity))
  const approvedAskers = params.approvedAskers ?? []
  const onWaiting = params.onWaiting ?? (() => undefined)
  const trust = params.trust ?? run.trust ?? TRUST_DEFAULT
  const ledger = params.ledger ?? attemptLedger()
  const names = units.flatMap((unit) =>
    unit.activities.map((activity) => activity.name),
  )
  const pending = new Map<
    string,
    Readonly<{ cause: string; violations: readonly string[] }>
  >()
  const visited = new Set<string>()
  const entered = new Map<
    number,
    Readonly<{ ctx: TActivityContext; ran: readonly TRan[] }>
  >()
  // The fold coordinates entries across forward steps, returns and regressions.
  let previousStage: number | undefined
  const stageStart = (index: number): number => {
    const prior = units.slice(0, index).findLastIndex((unit) => unit.endsStage)
    return prior + 1
  }
  const stageActivities = (index: number): readonly TActivity[] => {
    const first = stageStart(index)
    const end = units.findIndex((unit, at) => at >= index && unit.endsStage)
    return units
      .slice(first, end < 0 ? units.length : end + 1)
      .flatMap((unit) => unit.activities)
  }

  const goBack = (
    ctx: TActivityContext,
    history: readonly TRegressionRecord[],
    request: Readonly<{
      kind: TReturnKind
      from: string
      destination: TActivity
      at: number
      because: string
      cause: string
      violations: readonly string[]
      onRefused: (reason: string) => TActivityContext
    }>,
  ): Promise<TActivityContext> => {
    const { destination, cause } = request
    const refusal = ledger.refusal(
      destination.instance,
      destination.attempts,
      cause,
    )
    if (refusal !== undefined) {
      recordNoReturn(run)({
        outcome: 'exhausted',
        kind: request.kind,
        from: request.from,
        reason: refusal.account,
        refusal,
      })
      return Promise.resolve(request.onRefused(refusal.account))
    }
    const record = {
      from: request.from,
      to: destination.name,
      because: request.because,
    }
    recordReturn(run)({
      ...record,
      kind: request.kind,
      instance: destination.instance,
    })
    pending.set(destination.instance, { cause, violations: request.violations })
    return fold(ctx, request.at, [...history, record])
  }

  const taskReturn = (
    ctx: TActivityContext,
    index: number,
    history: readonly TRegressionRecord[],
    verdict: Extract<TMomentVerdict, { kind: 'fail' }>,
  ): Promise<TActivityContext> => {
    const destination = destinationOf(run, units)(verdict.writer)
    const tasks = verdict.tasks.join(', ')
    const reason =
      destination === undefined
        ? `${verdict.moment} task(s) ${tasks} failed and this chain holds no Activity to return to ('${verdict.writer.instance}' changed files last)`
        : verdict.moment === 'before' && destination.unit >= stageStart(index)
          ? `before task(s) ${tasks} failed and '${verdict.writer.instance}', which changed files last, is not ahead of the stage being entered; returning to it would start the stage`
          : undefined
    const blocked = (blockedReason: string): TActivityContext => {
      recordUnreached(run, units.slice(index), 'cancelled', blockedReason)
      params.onTasksBlocked?.({
        moment: verdict.moment,
        tasks: verdict.tasks,
        reason: blockedReason,
      })
      return {
        ...ctx,
        outcomes: [
          ...ctx.outcomes,
          { activity: `tasks:${verdict.moment}`, accepted: false },
        ],
      }
    }
    if (reason !== undefined || destination === undefined) {
      const blockedReason = reason ?? 'no destination'
      recordNoReturn(run)({
        outcome: 'exhausted',
        kind: 'failed-check',
        from: `tasks:${verdict.moment}`,
        reason: blockedReason,
        refusal: undefined,
      })
      return Promise.resolve(blocked(blockedReason))
    }
    const cause = taskCause(verdict.moment, verdict.tasks)
    return goBack(ctx, history, {
      kind: 'failed-check',
      from: `tasks:${verdict.moment}`,
      destination: destination.activity,
      at: destination.unit,
      because: cause,
      cause,
      violations: verdict.violations,
      onRefused: blocked,
    })
  }

  const settleAfter = async (
    index: number,
    ctx: TActivityContext,
    ran: readonly TRan[],
  ): Promise<Readonly<{ ctx: TActivityContext; ran: readonly TRan[] }>> => {
    const unit = units[index]
    if (params.moments === undefined || unit === undefined || !unit.endsStage)
      return { ctx, ran }
    const moments = params.moments
    const stage = stageActivities(index)
    const eligible = stage.filter((activity) => {
      const at = units.findIndex((one) => one.activities.includes(activity))
      const entry = entered
        .get(at)
        ?.ran.find((one) => one.activity.instance === activity.instance)
      return (
        entry !== undefined &&
        gateReason({
          activity: activity.name,
          envelope: entry.result.previous,
          approvedAskers,
          hasSuccessor: at + 1 < units.length || params.hasSuccessor === true,
          trust,
        })?.kind !== 'escalated'
      )
    })
    const verdict = await moments.after(
      stage,
      stage
        .filter((activity) => !eligible.includes(activity))
        .map((activity) => activity.instance),
    )
    const failing = eligible.filter(
      (activity) =>
        (verdict.get(activity.instance)?.violations.length ?? 0) > 0,
    )
    if (failing.length === 0) return { ctx, ran }
    const repaired = await failing.reduce<
      Promise<Readonly<{ ctx: TActivityContext; ran: readonly TRan[] }>>
    >(async (prior, activity) => {
      const state = await prior
      const at = units.findIndex((one) => one.activities.includes(activity))
      const ownUnit = units[at]
      const entry = entered.get(at)
      if (ownUnit === undefined || entry === undefined) return state
      const violations = verdict.get(activity.instance)?.violations ?? []
      ensureRetry(run, ledger)(activity, violations)
      const retried = await retry({
        run,
        unit: ownUnit,
        ctx: entry.ctx,
        ledger,
        moments,
        ...(params.rejection === undefined
          ? {}
          : { rejection: params.rejection }),
      })(activity, violations)
      const settled = await settleGates({
        run,
        unit: ownUnit,
        ctx: entry.ctx,
        ran: [retried],
        ...(params.rejection === undefined
          ? {}
          : { rejection: params.rejection }),
        ledger,
        trust,
        approvedAskers,
        hasSuccessor: at + 1 < units.length || params.hasSuccessor === true,
        moments,
      })
      const replacement = settled[0] ?? retried
      entered.set(at, {
        ...entry,
        ran: entry.ran.map((one) =>
          one.activity.instance === activity.instance ? replacement : one,
        ),
      })
      if (at === index)
        return {
          ...state,
          ran: state.ran.map((one) =>
            one.activity.instance === activity.instance ? replacement : one,
          ),
        }
      const envelope = replacement.result.previous
      return {
        ...state,
        ctx: {
          ...state.ctx,
          upstream:
            envelope === undefined
              ? state.ctx.upstream.filter(
                  (one) => one.activity !== activity.name,
                )
              : [
                  ...new Map([
                    ...state.ctx.upstream.map(
                      (one) => [one.activity, one] as const,
                    ),
                    [
                      activity.name,
                      { activity: activity.name, envelope },
                    ] as const,
                  ]).values(),
                ],
          previous:
            state.ctx.previousStep === activity.name
              ? envelope
              : state.ctx.previous,
          outcomes: [
            ...state.ctx.outcomes,
            { activity: activity.name, accepted: replacement.result.accepted },
          ],
        },
      }
    }, Promise.resolve({ ctx, ran }))
    return settleAfter(index, repaired.ctx, repaired.ran)
  }

  /** Where in `names` a Unit's first Activity sits, for the regression rules. */
  const startOf = (index: number): number =>
    units
      .slice(0, index)
      .reduce((sofar, unit) => sofar + unit.activities.length, 0)

  /** The Unit that holds a named Activity, for a regression's destination. */
  const unitHolding = (name: string): number =>
    units.findIndex((unit) =>
      unit.activities.some((activity) => activity.name === name),
    )

  const pendingCause = (
    index: number,
    history: readonly TRegressionRecord[],
  ): string => {
    const returned = history.at(-1)
    return entered.has(index) && returned !== undefined
      ? downstreamCause(returned.to)
      : (params.cause ?? FIRST_ATTEMPT)
  }

  const fold = async (
    ctx: TActivityContext,
    index: number,
    history: readonly TRegressionRecord[],
  ): Promise<TActivityContext> => {
    const unit = units[index]
    if (unit === undefined) {
      const verdict = await params.moments?.deliver(ctx)
      return verdict?.kind === 'fail'
        ? taskReturn(ctx, index, history, verdict)
        : ctx
    }
    const cause = pendingCause(index, history)
    if (entered.has(index)) {
      const refused = unit.activities.flatMap((activity) => {
        const refusal = ledger.refusal(
          activity.instance,
          activity.attempts,
          pending.get(activity.instance)?.cause ?? cause,
        )
        return refusal === undefined ? [] : [refusal]
      })
      if (refused.length > 0) {
        const account = refused.map((one) => one.account).join('\n')
        for (const refusal of refused) run.console.note(refusal.account)
        recordUnreached(run, units.slice(index), 'cancelled', account)
        return {
          ...ctx,
          outcomes: [
            ...ctx.outcomes,
            ...refused.map((one) => ({
              activity: `attempts:${one.instance}`,
              accepted: false,
            })),
          ],
        }
      }
    }
    const first = stageStart(index)
    const replaying = unit.activities.every(
      (activity) =>
        run.resume.has(activity.params.name) &&
        !visited.has(activity.params.name),
    )
    if (first !== previousStage && !replaying) {
      const verdict = await params.moments?.before(stageActivities(index))
      if (verdict?.kind === 'fail')
        return taskReturn(ctx, index, history, verdict)
    }
    previousStage = first
    const hasSuccessor =
      index + 1 < units.length || params.hasSuccessor === true
    const gated = await settleGates({
      run,
      unit,
      ctx,
      ran: await runUnit(run, unit, ctx, {
        ledger,
        cause,
        pending,
        ...(params.rejection === undefined
          ? {}
          : { rejection: params.rejection }),
        ...(params.moments === undefined ? {} : { moments: params.moments }),
      }),
      ledger,
      trust,
      approvedAskers,
      hasSuccessor,
      ...(params.rejection === undefined
        ? {}
        : { rejection: params.rejection }),
      ...(params.moments === undefined ? {} : { moments: params.moments }),
    })
    for (const activity of unit.activities) {
      pending.delete(activity.instance)
      visited.add(activity.params.name)
    }
    entered.set(index, { ctx, ran: gated })
    const afterStage = await settleAfter(index, ctx, gated)
    const ran = afterStage.ran
    const composedCtx = afterStage.ctx
    noteDisagreement(run, unit, ran)
    noteUnexpectedChanges(run, unit, ran)

    const produced: readonly TUpstream[] = ran.flatMap((one) =>
      one.result.previous === undefined
        ? []
        : [{ activity: one.activity.name, envelope: one.result.previous }],
    )
    // Map replacement retains first-production order while bounding the
    // history to the latest envelope per participant, not per attempt.
    const upstream = [
      ...new Map(
        [...composedCtx.upstream, ...produced].map((one) => [
          one.activity,
          one,
        ]),
      ).values(),
    ]
    // The first superseding result wins within a Unit, regardless of which
    // concurrent sibling finished first. Annotations never replace the work.
    const superseding = ran.find((one) => {
      const name =
        one.activity.params.kind === 'agent'
          ? one.activity.params.owner
          : one.activity.name
      // Rehydrating an already-carried result is not new work. In particular,
      // replaying the original builder must not displace a later revision.
      const replayed =
        carriedInitially.has(one.activity.name) &&
        isReplayedActivityRunId(
          run.runId,
          handleIdOf(run, one.activity.instance),
        )

      return (
        one.result.previous !== undefined &&
        activitySuccession(run.cfg.activities, name) === 'supersedes' &&
        !replayed
      )
    })
    const primary = ran[0]
    const last = ran.at(-1)
    const next: TActivityContext = {
      ...composedCtx,
      previous: superseding?.result.previous ?? composedCtx.previous,
      previousStep:
        superseding === undefined
          ? composedCtx.previousStep
          : superseding.activity.name,
      upstream,
      cohort: [],
      outcomes: [
        ...composedCtx.outcomes,
        ...ran.map((one) => ({
          activity: one.activity.name,
          accepted: one.result.accepted,
        })),
      ],
    }

    const activity = (unit.strategy === 'concurrent' ? primary : last)?.activity
    if (activity === undefined) {
      return fold(next, index + 1, history)
    }
    const result = (unit.strategy === 'concurrent' ? primary : last)?.result

    // Stop for a person BEFORE deciding anything about regression: a stage
    // that left a consequential question has handed the decision to a human,
    // and the chain must not reason its way past it in the meantime.
    /*
     * A stage that was already successful before this process started has
     * already been gated, and the person already answered — that answer is
     * why the run is running again. Asking a second time is an approve loop:
     * approve, resume, replay, gate, approve, forever. Observed exactly that
     * way on the first live test of resuming from a gate.
     */
    const gates = ran.flatMap((one) => {
      const replayed = isReplayedActivityRunId(
        run.runId,
        handleIdOf(run, one.activity.instance),
      )
      if (replayed) return []
      const reason = gateReason({
        activity: one.activity.name,
        envelope: one.result.previous,
        approvedAskers,
        hasSuccessor,
        trust,
      })

      return reason === undefined ? [] : [reason]
    })
    /*
     * The first in declaration order, when a concurrent Stage raised several.
     * They are all recorded in the Unit's outcomes; the run can only wait on
     * one thing, and waiting on the earliest is the one choice that does not
     * depend on which agent happened to finish first.
     */
    const gate = gates[0]
    if (gate !== undefined) {
      for (const one of ran) {
        if (
          gates.some(
            (reason) =>
              reason.kind === 'escalated' &&
              reason.activity === one.activity.name,
          )
        ) {
          settleStatus(run, handleIdOf(run, one.activity.instance), 'waiting')
        }
      }
      const path = writeDecisionRequest(run.contextHandoffDir, gate, run.runId)
      run.console.note(
        `waiting for you: '${gate.activity}' escalated ${gate.questions.length} question(s) it may not settle at this trust level — ${path}`,
      )
      run.tracer.event({
        run_id: run.runId,
        activity_run_id: handleIdOf(
          run,
          ran.find((one) => one.activity.name === gate.activity)?.activity
            .instance ?? gate.activity,
        ),
        type: 'log',
        name: 'human_gate_open',
        payload: {
          stage: gate.activity,
          unit: unit.stage,
          kind: gate.kind,
          request: path,
        },
      })
      recordUnreached(
        run,
        units.slice(index + 1),
        'blocked',
        `waiting for a person after '${gate.activity}'`,
      )
      onWaiting({ reason: gate, path })
      return next
    }

    /*
     * The last stage's consequential questions are no longer a gate, but they
     * are still the most important thing the run produced. Said once, on the
     * console and in the trace, so a reader who only sees the tail sees them.
     */
    /*
     * Anything this stage decided for itself because the dial allowed it.
     * Said as it happens AND collected for the end: a decision nobody
     * reviewed must not be discoverable only by reading an envelope.
     */
    for (const one of ran) {
      for (const decided of selfAnswered(one.result.previous, trust)) {
        run.console.note(
          `'${one.activity.name}' answered its own question: ${decided.question} → ${decided.answer}`,
        )
        run.tracer.event({
          run_id: run.runId,
          activity_run_id: handleIdOf(run, one.activity.name),
          type: 'log',
          name: 'self_answered',
          payload: { activity: one.activity.name, ...decided, trust },
        })
      }
    }

    const trailing = hasSuccessor
      ? []
      : blockingQuestions(result?.previous, trust)
    if (trailing.length > 0) {
      run.console.note(
        `'${activity.name}' finished the chain with ${trailing.length} open ` +
          'question(s) — nothing is blocked, but they are yours to answer:',
      )
      for (const question of trailing) {
        run.console.note(`  - ${question}`)
      }
      run.tracer.event({
        run_id: run.runId,
        activity_run_id: handleIdOf(run, activity.name),
        type: 'log',
        name: 'open_questions',
        payload: { activity: activity.name, questions: trailing },
      })
    }

    /*
     * A regression spends from the destination's own budget, like every
     * other autonomous re-execution. It was a separate cap of one per
     * stage, which let a bad input burn a gate retry, a revision AND a lap
     * of the chain before anybody was asked.
     */
    const destination = units
      .flatMap((one) => one.activities)
      .find(
        (activity) =>
          activity.name === regressionOf(result?.previous)?.activity,
      )
    const verdict = regressionVerdict({
      request: regressionOf(result?.previous),
      names,
      askedAt: startOf(index),
    })

    const refusedReturn = (reason: string): TActivityContext => {
      // Not a throw: the stage did its job and said something true. The run
      // is what cannot continue, and `finish` settles that with the reason.
      // A stage that reported `fail` alongside its request still failed: the
      // regression was its only way forward, and it was not granted.
      if (result?.previous?.status === 'fail') {
        settleStatus(run, handleIdOf(run, activity.instance), 'fail')
      }
      recordUnreached(run, units.slice(index + 1), 'cancelled', reason)
      return {
        ...next,
        outcomes: [
          ...next.outcomes,
          { activity: activity.name, accepted: false },
        ],
      }
    }

    if (verdict.kind === 'refused') {
      recordNoReturn(run)({
        outcome: 'refused',
        kind: 'chosen',
        from: activity.name,
        reason: verdict.reason,
        refusal: undefined,
      })
      return refusedReturn(`regression refused: ${verdict.reason}`)
    }
    if (verdict.kind === 'regress' && destination !== undefined) {
      const because = regressionOf(result?.previous)?.because ?? ''
      return goBack(next, history, {
        kind: 'chosen',
        from: activity.name,
        destination,
        at: unitHolding(verdict.to),
        because,
        cause: regressionCause(activity.name, because),
        violations: [],
        onRefused: refusedReturn,
      })
    }

    const boundary = await params.afterUnit?.(next, index)
    const after = boundary?.ctx ?? next
    if (boundary?.stopReason !== undefined) {
      recordUnreached(
        run,
        units.slice(index + 1),
        boundary.stopStatus ?? 'cancelled',
        boundary.stopReason,
      )
      return after
    }
    return fold(after, index + 1, history)
  }
  return fold(start, 0, [])
}

/**
 * The serial case, for callers that have a list of Activities and no Stages.
 *
 * The revise loop is the honest example: it re-runs one Activity and then one
 * reviewer, which is a sequence by construction and has no Stage to belong
 * to. Expressed as one Unit per activity, which is what serial means.
 */
export const runActivities = (
  params: Readonly<{
    run: TRun
    activities: readonly TActivity[]
    rejection?: TActivityContext['rejection']
    start: TActivityContext
    approvedAskers?: readonly string[]
    onWaiting?: (waiting: TWaiting) => void
    hasSuccessor?: boolean
    trust?: number
    ledger?: TAttemptLedger
    cause?: string
  }>,
): Promise<TActivityContext> => {
  const { activities, ...rest } = params

  return runUnits({
    ...rest,
    units: activities.map((activity) => ({
      stage: activity.name,
      strategy: 'serial' as const,
      activities: [activity],
      endsStage: true,
    })),
  })
}
