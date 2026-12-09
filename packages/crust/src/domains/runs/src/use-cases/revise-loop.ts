/**
 * The bounded revise loop: each review group answers to its preceding writer.
 *
 * Consecutive judging Activities — any whose registry entry declares
 * `output: reviewOutput` — feed their blocking findings back to that writer,
 * re-ask every member, and settle approved, deadlocked, or out of rounds.
 *
 * Each round spends one attempt of the writer's chain instance and one
 * of each review. Every execution shares that instance's ceiling, whatever
 * caused it. Check the writer and every review before starting a round,
 * so no revision starts that the group has no budget left to judge.
 * A team needing more rounds raises the writer's and its reviews' budgets.
 *
 * Three rules the HARNESS applies, because neither agent may settle its own
 * disagreement:
 *
 *   - a finding a declared check decides may not be disputed at all
 *     (`gates/dispute-gates.ts` — exit status is not a matter of opinion)
 *   - a dispute must carry evidence with a shape, or the gate rejects it the
 *     way `verdict_consistent` rejects an approval that ships blocking items
 *   - a finding raised twice with no new evidence on either side ends the loop
 *     and surfaces to the developer; this file counts the repeats
 *
 * Each group's ledger is PERSISTED in the handoff directory rather than rebuilt
 * from envelopes. Replay keeps only a participant's LATEST envelope, not one
 * per attempt — so on `--resume` a replayed `code-review` and `code-review_2`
 * hand back the same object, and a ledger built from them would see a repeat
 * that never happened.
 */

import { join } from 'node:path'
import type {
  TActivity,
  TActivityConfig,
  TActivityContext,
  TActivityOptions,
  TActivityOutcome,
  TBuildOutput,
  TEnvelopeBase,
  TEnvelopeSpec,
  TPiCrustConfig,
  TPlanOutput,
  TRejection,
  TReviewOutput,
  TRevises,
  TRun,
  TUnit,
} from '../../../../lib/contracts'
import {
  acceptedExcluding,
  activityRunName,
  allAccepted,
  buildOutput,
  DEFAULT_ACTIVITY_OPTIONS,
  envelopeNamed,
  narrowEnvelope,
  reviewOutput,
} from '../../../../lib/contracts'
import { writeText } from '../../../../lib/system'
import type { TAgentPorts } from '../../../activities'
import { agentActivity, runnableActivities } from '../../../activities'
import type { TRoundRecord } from '../../../gates'
import {
  disputeFilename,
  disputesSupported,
  lastAgentRound,
  outputChecks,
  personFindingsOwed,
  personRound,
  readLedger,
  renderReport,
  roundRecord,
  unmovedFindings,
  writeLedger,
} from '../../../gates'
import type { TAttemptLedger } from './attempts'
import {
  attemptLedger,
  chargedTo,
  reReviewCause,
  reviseCause,
} from './attempts'
import type { TWaiting } from './run-activities'
import { runActivities, runUnits } from './run-activities'

/** Preserve the trailing build-contract loop's name; other groups get their writer's. */
export const reviseName = (
  reviser: Readonly<Pick<TActivityConfig, 'name' | 'output'>>,
  trailing: boolean,
  instance = 1,
): string =>
  trailing && envelopeNamed(reviser.output) === buildOutput
    ? 'revise'
    : activityRunName(`revise-${reviser.name}`, instance)

export type TReviewGroup = Readonly<{
  /** the judging Activities, in chain order */
  members: readonly string[]
  /** index of the first member in the chain */
  at: number
}>

export type TLoopOutcome =
  | 'not-applicable'
  | 'waiting'
  | 'approved'
  | 'deadlocked'
  | 'exhausted'

export type TReviseLoopResult = Readonly<{
  revises?: TRevises
  ctx: TActivityContext
  outcome: TLoopOutcome
  accepted: boolean
  reason: string
}>

/**
 * Does this Activity rule on a change somebody else made?
 *
 * The registry answers, never a list of names kept here. An Activity is a
 * review because its entry declares `output: reviewOutput` — the same
 * evidence `envelopeAccepted` already trusts to decide whether a rejection
 * counts, and configuration rather than code, so a team that names its
 * reviewer anything at all keeps the loop.
 *
 * Resolved through `envelopeNamed` rather than compared to `reviewOutput.name`:
 * an entry names the CATALOGUE KEY (`reviewOutput`) and the spec's own name is
 * `ReviewOutput`, so comparing the two strings is always false.
 *
 * The payload cannot answer this: `reviewOutputSchema` parses a build
 * envelope and fills `approved: false` from its default, so sniffing the
 * shape would read "not approved" off work that was never judged.
 */
const judges = (cfg: TPiCrustConfig, name: string): boolean => {
  const activity = cfg.activities.find((one) => one.name === name)

  return (
    activity !== undefined && envelopeNamed(activity.output) === reviewOutput
  )
}

/** Every maximal run of judging Activities, regardless of Stage boundaries. */
export const reviewGroups = (
  names: readonly string[],
  cfg: TPiCrustConfig,
): readonly TReviewGroup[] => {
  const judging = names.map((name) => judges(cfg, name))
  const boundaries = judging.flatMap((one, at) =>
    one === (judging[at - 1] ?? false) ? [] : [at],
  )
  return boundaries.flatMap((at, which) =>
    judging[at]
      ? [{ members: names.slice(at, boundaries[which + 1]), at }]
      : [],
  )
}

/** Does a chain of these names get the loop at all? */
export const loopApplies = (
  names: readonly string[],
  cfg: TPiCrustConfig,
): boolean => reviewGroups(names, cfg).length > 0

/**
 * The Activity that answers a review, and the prompts the round runs with.
 *
 * `revise` is no longer a registry entry: no Lifecycle names it, and an
 * entry nothing can name is an entry that drifts. The loop invokes the
 * WRITER itself — the nearest non-judging Activity before this group —
 * with the dispute gate added and the findings in its prompt.
 */
export const reviserFor = (
  cfg: TPiCrustConfig,
  names: readonly string[],
  group: TReviewGroup,
): TActivityConfig | undefined => {
  const writer = names.slice(0, group.at).findLast((name) => !judges(cfg, name))

  return cfg.activities.find((one) => one.name === writer)
}

/** Catalogue schemas declare the two fields a revise round consumes. */
const supportsRevision = (
  spec: TEnvelopeSpec<TEnvelopeBase> | undefined,
): spec is TEnvelopeSpec<TBuildOutput | TPlanOutput> =>
  spec !== undefined &&
  ['disputes', 'changed_files'].every((field) =>
    spec.fieldNames.includes(field),
  )

/** Agents a chain needs once the loop may run — the reviser joins the roster. */
export const loopAgents = (
  cfg: TPiCrustConfig,
  names: readonly string[],
): readonly string[] => {
  return [
    ...new Set(
      reviewGroups(names, cfg).flatMap((group) => {
        const reviser = reviserFor(cfg, names, group)

        return reviser !== undefined &&
          supportsRevision(envelopeNamed(reviser.output))
          ? [reviser.name]
          : []
      }),
    ),
  ]
}

/**
 * The reviser, under the group's Activity Run name.
 *
 * Its own output type and prompts, plus `disputesSupported`, which is what
 * stops "I disagree" being an answer. Every round runs under the same
 * Activity Run name. `chargedTo` redirects its spending to the writer's
 * chain instance without changing the recorded run name.
 */
export const reviseActivity = (
  reviser: TActivityConfig,
  options: Readonly<Partial<TActivityOptions>>,
  agentPorts?: TAgentPorts,
  name = reviseName(reviser, true),
): TActivity => {
  const spec = envelopeNamed(reviser.output)
  if (!supportsRevision(spec)) {
    throw new Error(`'${reviser.name}' has no revisable envelope contract`)
  }
  const activity = agentActivity(
    {
      config: {
        ...reviser,
        purpose:
          'Answer every blocking finding the review named — fix it, or ' +
          'dispute it with evidence',
      },
      spec,
      gates: [...outputChecks(spec), disputesSupported],
    },
    { ...DEFAULT_ACTIVITY_OPTIONS, ...options, instance: 1 },
    agentPorts,
  )

  return {
    ...activity,
    name,
    instance: name,
    params: { ...activity.params, name },
    replay: (ctx) => activity.replay(ctx, name),
  }
}

/** What `finish` is told, per outcome. The developer's next move is in it. */
export const outcomeReason = (
  outcome: TLoopOutcome,
  params: Readonly<{
    unmoved: number
    reportPath: string
    fallback: string
    account: string
  }>,
): string => {
  if (outcome === 'deadlocked') {
    return (
      `the review repeated ${params.unmoved} finding(s) the revise did not ` +
      `move, and neither side added evidence — see ${params.reportPath}`
    )
  }
  if (outcome === 'exhausted') {
    return `${params.account}\nsee ${params.reportPath}`
  }
  return params.fallback
}

/**
 * Every named verdict the group handed back, for the round record.
 *
 * `upstream` carries the run's latest envelope per participant, so every
 * group member is available even when the reviews ran in separate Stages.
 * Select by the producing Activity's name, not by an envelope's shape: a
 * writer's envelope can also parse as a review because of schema defaults.
 */
type TGroupReview = Readonly<{ activity: string; review: TReviewOutput }>

const reviewsIn = (
  ctx: TActivityContext,
  group: readonly string[],
): readonly TGroupReview[] => {
  const carried = ctx.upstream.filter((one) => group.includes(one.activity))

  return carried.flatMap((one) => {
    const review = narrowEnvelope(reviewOutput, one.envelope)

    return review === undefined ? [] : [{ activity: one.activity, review }]
  })
}

/**
 * The verdicts a context carries, or a refusal to invent one.
 *
 * A loop that reaches here with no review envelope at all has been composed
 * wrong, and guessing an empty verdict would send the builder to revise
 * against nothing.
 */
const reviewsOf = (
  ctx: TActivityContext,
  group: readonly string[],
): readonly TGroupReview[] => {
  const reviews = reviewsIn(ctx, group)
  if (reviews.length === 0) {
    throw new Error(
      'revise loop: the Stage before it produced no review envelope — the ' +
        'loop only applies to a group of Activities whose registry ' +
        'entry declares `output: reviewOutput`',
    )
  }

  return reviews
}

/**
 * Did every re-asked review approve?
 *
 * Read from the outcomes rather than from the envelopes, because an outcome
 * exists for every member whether or not its envelope is still reachable,
 * and because `envelopeAccepted` already decided what approval means for a
 * review contract. One rejection in the group opens another round: a group
 * is approved when nobody in it is still saying no.
 *
 * The LAST outcome per member, because a member re-asked by a previous round
 * has more than one.
 */
export const groupApproved = (
  outcomes: readonly TActivityOutcome[],
  group: readonly string[],
): boolean =>
  group.every(
    (name) =>
      outcomes.findLast((outcome) => outcome.activity === name)?.accepted ===
      true,
  )

const approvedOf = (ctx: TActivityContext, group: readonly string[]): boolean =>
  groupApproved(ctx.outcomes, group)

type TLoopState = Readonly<{
  ctx: TActivityContext
  rounds: readonly TRoundRecord[]
}>

/**
 * Run the loop. Returns what the workflow should settle the run with.
 *
 * Every activityRun goes through `runActivities`, so `--resume`, tracing and gates need
 * nothing new — the loop is composition, not a second driver.
 */
export const runReviseLoop = (
  run: TRun,
  params: Readonly<{
    names: readonly string[]
    rejection?: TRejection
    /** the boundary being settled; defaults to the last group for direct callers */
    group?: TReviewGroup
    /** how each round re-asks the group; omitted means one at a time */
    reAskStrategy?: TUnit['strategy']
    options: Readonly<Partial<TActivityOptions>>
    ctx: TActivityContext
    fallbackReason: string
    approvedAskers?: readonly string[]
    onWaiting?: (waiting: TWaiting) => void
    /** the run's one budget; the loop spends from it like everything else */
    ledger?: TAttemptLedger
    /** In-process agent boundary for driver tests; omitted for live runs. */
    agentPorts?: TAgentPorts
  }>,
): Promise<TReviseLoopResult> => {
  const selected = params.group ?? reviewGroups(params.names, run.cfg).at(-1)
  const notApplicable = (): Promise<TReviseLoopResult> =>
    Promise.resolve({
      ctx: params.ctx,
      outcome: 'not-applicable',
      accepted: allAccepted(params.ctx.outcomes),
      reason: params.fallbackReason,
    })
  if (selected === undefined) {
    return notApplicable()
  }
  const group = selected.members
  const reviser = reviserFor(run.cfg, params.names, selected)
  if (reviser === undefined) {
    run.console.note(
      `review group [${group.join(', ')}] is not applicable: no preceding writer`,
    )
    return notApplicable()
  }
  const spec = envelopeNamed(reviser.output)
  if (!supportsRevision(spec)) {
    const missing = ['disputes', 'changed_files'].filter(
      (field) => !spec?.fieldNames.includes(field),
    )
    run.console.note(
      `review group [${group.join(', ')}] is not applicable: '${reviser.name}' ` +
        `lacks ${missing.join(' and ')} in ${reviser.output}`,
    )
    return notApplicable()
  }
  const occurrence = reviewGroups(params.names, run.cfg).filter(
    (one) =>
      one.at <= selected.at &&
      reviserFor(run.cfg, params.names, one)?.name === reviser.name,
  ).length
  const name = reviseName(
    reviser,
    selected.at + group.length === params.names.length,
    occurrence,
  )

  const writerAt = params.names.slice(0, selected.at).lastIndexOf(reviser.name)
  const writerInstance = activityRunName(
    reviser.name,
    params.names.slice(0, writerAt + 1).filter((one) => one === reviser.name)
      .length,
  )
  const ledger = chargedTo(params.ledger ?? attemptLedger())(
    name,
    writerInstance,
  )

  const settle = (
    state: TLoopState,
    outcome: TLoopOutcome,
    unmoved: readonly string[],
    account = '',
  ): TReviseLoopResult => {
    const reportPath = join(run.contextHandoffDir, disputeFilename(name, 'md'))
    if (outcome === 'deadlocked' || outcome === 'exhausted') {
      writeText(reportPath, renderReport(state.rounds, unmoved))
      run.console.note(`unresolved findings written to ${reportPath}`)
    }
    return {
      ctx: state.ctx,
      ...(outcome === 'deadlocked' || outcome === 'exhausted'
        ? {
            revises: { activity: reviser.name, run: name, reviews: [...group] },
          }
        : {}),
      outcome,
      /*
       * Exactly the verdicts this loop re-asks are set aside, and no
       * others. A rejection nobody revisited stays decisive: excluding it
       * would report a run accepted over a reviewer that is still saying
       * no.
       */
      accepted:
        acceptedExcluding(state.ctx.outcomes, group) && outcome === 'approved',
      reason: outcomeReason(outcome, {
        unmoved: unmoved.length,
        reportPath,
        fallback: params.fallbackReason,
        account,
      }),
    }
  }

  const persisted = readLedger(run, name)
  const rejection = params.rejection
  const ownRejection =
    rejection?.kind === 'acceptance' && rejection.activity === name
      ? rejection
      : undefined
  const roundsWithPerson =
    ownRejection !== undefined &&
    !persisted.some(
      (record) =>
        record.person?.from === ownRejection.from &&
        record.person.at === ownRejection.at,
    )
      ? [
          ...persisted,
          personRound({
            ...ownRejection,
            round: (persisted.at(-1)?.round ?? 1) + 1,
          }),
        ]
      : persisted
  if (roundsWithPerson !== persisted) writeLedger(run, roundsWithPerson, name)

  if (
    approvedOf(params.ctx, group) &&
    personFindingsOwed(roundsWithPerson).length === 0
  ) {
    return Promise.resolve({
      ctx: params.ctx,
      outcome: 'approved',
      accepted: acceptedExcluding(params.ctx.outcomes, group),
      reason: params.fallbackReason,
    })
  }

  /** Keep the chain review's recorded name and account when asking again. */
  const reAsked = (): readonly TActivity[] =>
    group.flatMap((name) =>
      runnableActivities([name], run.cfg, params.options, params.agentPorts),
    )

  // The chain's own review is round 1; it had no revise before it. A resumed
  // run reads the rounds back rather than re-deriving them from envelopes.
  const initialReviews = reviewsOf(params.ctx, group)
  const opening: TLoopState = {
    ctx: params.ctx,
    rounds:
      roundsWithPerson.length > 0
        ? roundsWithPerson
        : [
            roundRecord({
              round: 1,
              reviews: initialReviews.map((one) => one.review),
              reviewers: initialReviews.map((one) => one.activity),
              revise: undefined,
            }),
          ],
  }

  const round = async (
    state: TLoopState,
    attempt: number,
  ): Promise<TReviseLoopResult> => {
    const reviewsToAsk = reAsked()
    const refusals = [
      ledger.refusal(name, reviser.attempts, reviseCause(attempt)),
      ...reviewsToAsk.map((review) =>
        ledger.refusal(
          review.instance,
          review.attempts,
          reReviewCause(attempt),
        ),
      ),
    ].flatMap((one) => (one === undefined ? [] : [one]))
    if (refusals.length > 0) {
      for (const refusal of refusals) run.console.note(refusal.account)
      return settle(
        state,
        'exhausted',
        [],
        refusals.map((one) => one.account).join('\n'),
      )
    }
    /*
     * Every re-asked reviewer's findings, in one round. A builder told about
     * the first reviewer's list and then, a round later, about the second's
     * pays twice for one disagreement it could have answered at once.
     */
    const blocking = [
      ...new Set([
        ...personFindingsOwed(state.rounds),
        ...reviewsIn(state.ctx, group).flatMap((one) => one.review.blocking),
      ]),
    ]
    run.console.note(
      `${name} round ${attempt} (${reviser.attempts - ledger.spent(name)} ` +
        `attempt(s) left): ${blocking.length} blocking`,
    )
    // The verdict being revisited is dropped from `accepted` before the round
    // runs: it is the question the loop exists to re-ask, and leaving it in
    // would make a later approval unable to turn the run green. Everything
    // before it — a failed `verify`, say — stays, and stays decisive.
    // The nested folds notify synchronously before returning their context.
    let waiting: TWaiting | undefined
    const onWaiting = (stopped: TWaiting): void => {
      waiting = stopped
      params.onWaiting?.(stopped)
    }
    const revising = reviseActivity(
      reviser,
      { ...params.options, blockingFindings: blocking },
      params.agentPorts,
      name,
    )
    const revised = await runActivities({
      run,
      activities: [
        {
          ...revising,
          execute: (ctx, handle) => {
            const answering = ctx.upstream.find((one) =>
              group.includes(one.activity),
            )
            return revising.execute(
              {
                ...ctx,
                // Only the reviser's input is overridden. The fold still carries
                // the superseding work, including when this is a cached replay.
                previous: answering?.envelope,
                previousStep: answering?.activity,
              },
              handle,
            )
          },
        },
      ],
      start: {
        ...state.ctx,
        /*
         * Findings travel in the reviser's options. Feedback carries gate
         * violations only, so a revise round selects its own prompt.
         */
        feedback: [],
      },
      ledger,
      cause: reviseCause(attempt),
      ...(params.rejection === undefined
        ? {}
        : { rejection: params.rejection }),
      approvedAskers: params.approvedAskers ?? [],
      onWaiting,
      trust: run.trust,
      hasSuccessor: true,
    })
    if (waiting !== undefined) {
      return settle({ ctx: revised, rounds: state.rounds }, 'waiting', [])
    }
    const revise = narrowEnvelope(
      spec,
      revised.upstream.find((one) => one.activity === name)?.envelope,
    )
    /*
     * One Unit, so every member of the group judges the SAME context — the
     * revise that just ran — rather than the member before it.
     *
     * The Unit runs with the strategy the caller established. `concurrent` is
     * passed only for a group that is exactly one concurrent Stage: the
     * write-overlap check at configuration load already passed for those
     * Activities, so attributing their writes by declared path is as sound
     * here as on their first pass. Any other group — one that crosses Stages,
     * or comes from serial Stages — was never checked as a Stage, and is
     * re-asked one at a time in the order the chain named it.
     */
    const reviewed = await runUnits({
      run,
      units: [
        {
          stage: name,
          strategy: params.reAskStrategy ?? 'serial',
          activities: reviewsToAsk,
          endsStage: true,
        },
      ],
      start: { ...revised, feedback: [] },
      ledger,
      cause: reReviewCause(attempt),
      ...(params.rejection === undefined
        ? {}
        : { rejection: params.rejection }),
      approvedAskers: params.approvedAskers ?? [],
      onWaiting,
      trust: run.trust,
    })
    if (waiting !== undefined) {
      return settle({ ctx: reviewed, rounds: state.rounds }, 'waiting', [])
    }

    const reviews = reviewsOf(reviewed, group)
    const record = roundRecord({
      round: (state.rounds.at(-1)?.round ?? 1) + 1,
      reviews: reviews.map((one) => one.review),
      reviewers: reviews.map((one) => one.activity),
      revise,
    })
    const rounds = [...state.rounds, record]
    writeLedger(run, rounds, name)
    const next: TLoopState = { ctx: reviewed, rounds }

    if (approvedOf(reviewed, group)) {
      return settle(next, 'approved', [])
    }
    const unmoved = unmovedFindings(
      lastAgentRound(state.rounds) ?? record,
      record,
    )
    if (unmoved.length > 0) {
      run.console.note(
        `deadlock: ${unmoved.length} finding(s) repeated with no new evidence ` +
          'on either side',
      )
      return settle(next, 'deadlocked', unmoved)
    }
    return round(next, attempt + 1)
  }

  return round(opening, 1)
}
