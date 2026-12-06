/** A stopped run records the question and exits; resume supplies its decision. */

import { join } from 'node:path'
import type {
  TEnvelopeBase,
  TRevises,
  TRun,
  TTreeWarning,
} from '../../../../lib/contracts'
import {
  blockingQuestions,
  questionsOf,
  rejectAvailable,
  stanceFor,
  TRUST_PROVISIONAL,
} from '../../../../lib/contracts'
import { writeText } from '../../../../lib/system'
import type { TWait } from '../../../trace'
import { crustArgv, shellLine } from './command-line'
import { invocationOf, resumeArgv } from './invocation'

export { blockingQuestions }
export const DECISION_FILENAME = 'decision-request.md'
/**
 * Why a run stopped for a person. Delivery needs no answer: the operator
 * resolves the refused commit, authentication or push and resumes the run.
 *
 * `activity`, not `stage`. The field has always held the name of one
 * Activity, and it was called `stage` back when a Stage was not a thing the
 * engine had. It is now, which made one word mean two levels of the model —
 * including, briefly, in a single trace payload carrying both.
 */
export type TGateReason =
  /**
   * A question the chain may not answer for itself at this trust level.
   *
   * Named for the act rather than for the old field: at low it is anything
   * consequential, at medium it is a question with no defensible answer or
   * one whose action reaches beyond this run, and at high it never fires.
   */
  | Readonly<{
      kind: 'escalated'
      activity: string
      questions: readonly string[]
    }>
  | Readonly<{
      kind: 'acceptance'
      activity: string
      detail: string
      revises?: TRevises
    }>
  /**
   * An agent chose the chain and is about to run it.
   *
   * Its own kind rather than a consequential question, because it is not a
   * question: nothing is missing and nothing needs answering. What is being
   * put to you is narrower — here is the work I propose to do on your behalf
   * and on your budget, shall I.
   */
  | Readonly<{ kind: 'plan'; activity: string; activities: readonly string[] }>
  | Readonly<{
      kind: 'delivery'
      activity: string
      cause: 'uncommitted' | 'forge'
      /** Non-empty only when cause is `uncommitted`. */
      outstanding: readonly TTreeWarning[]
      /** Non-empty only when cause is `forge`. */
      refusal: string
    }>

/**
 * What a stage decided for itself because the dial let it.
 *
 * Reported at the end of the run rather than buried in an envelope: a chain
 * that answered five of its own questions has made five decisions nobody
 * reviewed, and the whole bargain of a raised trust level is that you get to
 * see them afterwards.
 */
export const selfAnswered = (
  envelope: TEnvelopeBase | undefined,
  level: number,
): readonly Readonly<{ question: string; answer: string }>[] =>
  questionsOf(envelope)
    .filter(
      (question) =>
        question.consequential &&
        stanceFor({
          level,
          answerable: question.provisional_answer.trim() !== '',
          beyondThisRun: question.beyond_this_run,
          consequential: true,
        }) === 'answer-provisionally',
    )
    .map((question) => ({
      question: question.question,
      answer:
        question.provisional_answer === ''
          ? '(no answer offered — the stage proceeded without one)'
          : question.provisional_answer,
    }))

/** An approved asker keeps its questions open without opening another wait. */
export const gateReason = (params: {
  readonly activity: string
  readonly envelope: TEnvelopeBase | undefined
  readonly approvedAskers: readonly string[]
  /** false on the final stage of the chain — nobody downstream can invent anything */
  readonly hasSuccessor: boolean
  /** how much the agents are trusted to answer for themselves */
  readonly trust: number
}): Extract<TGateReason, { kind: 'escalated' }> | undefined => {
  if (params.approvedAskers.includes(params.activity)) return undefined
  const questions = blockingQuestions(params.envelope, params.trust)
  if (
    questions.length > 0 &&
    (params.hasSuccessor || params.envelope?.status === 'fail')
  ) {
    return { kind: 'escalated', activity: params.activity, questions }
  }
  return undefined
}

/**
 * The exact command that picks this run back up — this invocation, plus
 * `--run-id` and `--resume`.
 *
 * Rebuilt from the argv the run was launched with, because flags are NOT
 * stored with the session. The recorded invocation keeps the original settings.
 *
 * Printed as the recipe, not as the path argv carries. The path is absolute,
 * which is correct and unreadable, and relative to nothing a stamped
 * repository contains — the runtime ships with the package. A command printed
 * to be copied has to be one that runs from where the developer is standing.
 *
 * The run's own resume flags are stripped and re-appended by `resumeArgv`
 * rather than kept in place, so the second gate of an already-resumed run
 * prints the same line as the first. Leaving them where they sat produced
 * `--resume` before `--run-id` on one gate and after it on the next — the
 * same command, read as two different ones by whoever is comparing them.
 */
export const resumeInvocation = (
  argv: readonly string[],
  runId: string,
): string => {
  const invocation = invocationOf(argv)
  return shellLine(
    crustArgv(invocation.command, resumeArgv(invocation.argv, runId)),
  )
}

/** Every way out of a wait, in the words the person can type. */
export const decisionOptions = (
  runId: string,
  wait: Readonly<Pick<TWait, 'kind' | 'activity' | 'revises'>> | undefined,
): readonly string[] => {
  const kind = wait?.kind ?? ''
  const reject =
    kind === 'escalated'
      ? [
          `crust resume ${runId} --decision reject ["<text>"]`,
          `    revise before continuing — \`${wait?.activity || 'the activity that asked'}\` runs again; text is optional: with it, the text is its correction; without it, it adopts its provisional answers and proceeds`,
        ]
      : kind === 'plan'
        ? [
            `crust resume ${runId} --decision reject "<text>"`,
            '    revise before continuing — `operator` chooses a chain again using your text, and the new chain is put to you again; text is required',
          ]
        : kind === 'acceptance'
          ? wait?.revises === undefined
            ? [
                'reject is unavailable at this wait',
                "    no single activity whose work was not accepted can be established from this run's record",
              ]
            : [
                `crust resume ${runId} --decision reject "<text>"`,
                `    revise before continuing — \`${wait.revises.activity}\` revises its work with your text as review findings, then ${wait.revises.reviews.join(', ')} check it again; text is required`,
              ]
          : []
  const end = [
    `crust resume ${runId} --decision end`,
    kind === 'delivery'
      ? '    stop — nothing further is pushed, no pull request is opened, and the run ends as stopped; add --status success or --status fail to record that instead'
      : kind === 'plan'
        ? '    stop — none of the chain runs and the run ends as stopped; add --status success or --status fail to record that instead'
        : kind === 'acceptance'
          ? '    stop — no pull request is opened and the run ends as stopped; add --status success or --status fail to record that instead'
          : '    stop — the run ends as stopped; add --status success or --status fail to record that instead',
  ]
  if (kind === 'delivery')
    return [
      `crust resume ${runId}`,
      '    retry delivery once what the error names is fixed',
      ...end,
    ]
  const text =
    kind === 'escalated'
      ? [
          'keep going — the activity that asked runs again and its questions stay open',
          'keep going using this context — the activity that asked runs again with your answer, and every later activity reads it',
        ]
      : kind === 'plan'
        ? [
            'keep going — run the chosen chain',
            'keep going using this context — run the chosen chain; its activities read your text',
          ]
        : kind === 'acceptance'
          ? [
              'keep going — open the pull request over the remaining findings',
              'keep going using this context — open the pull request; your text is recorded with it',
            ]
          : undefined
  return text === undefined
    ? end
    : [
        `crust resume ${runId} --decision approve`,
        `    ${text[0]}`,
        `crust resume ${runId} --decision answer "<text>"`,
        `    ${text[1]}`,
        ...reject,
        ...end,
      ]
}

export const renderDecisionRequest = (
  reason: TGateReason,
  runId: string,
): string => {
  const why =
    reason.kind === 'plan'
      ? '## The chain it chose\n\n' +
        reason.activities
          .map((activity, index) => `${index + 1}. \`${activity}\``)
          .join('\n') +
        '\n\nRaise --trust-level to 50 or above to run the chosen chain without this stop.'
      : reason.kind === 'escalated'
        ? '## Why\n\nQuestions it may not settle at this trust level:\n\n' +
          reason.questions.map((question) => `- ${question}`).join('\n')
        : reason.kind === 'acceptance'
          ? `## Why\n\n${reason.detail}`
          : '## Why\n\n' +
            (reason.cause === 'forge'
              ? reason.refusal
              : reason.outstanding
                  .map(
                    (warning) =>
                      `- ${warning.activities.join(', ')}: ${warning.paths.length} path(s) — ${warning.note}`,
                  )
                  .join('\n'))
  const delivery =
    reason.kind === 'delivery'
      ? '\n\nNo answer is needed to retry. For a signing or SSH agent such as 1Password, be present to approve its prompt. Resuming retries each refused commit once under your own signing configuration. ' +
        (reason.cause === 'uncommitted'
          ? 'Nothing has been pushed and no pull request is open.'
          : 'Nothing reached the forge.')
      : ''
  const wait = {
    kind: reason.kind,
    activity: reason.activity,
    revises: reason.kind === 'acceptance' ? reason.revises : undefined,
  }
  const summary = rejectAvailable(wait)
    ? 'approve keeps going; answer keeps going using this context; reject revises before continuing; end stops.'
    : 'approve keeps going; answer keeps going using this context; end stops.'
  return `# Waiting for you\n\nNothing is running.\n\nRun \`${runId}\` stopped at \`${reason.activity}\`.\n\n${why}${delivery}\n\n## What happens next\n\n${summary}\n\n\`\`\`text\n${decisionOptions(runId, wait).join('\n')}\n\`\`\`\n`
}

export const decisionPath = (handoffDir: string): string =>
  join(handoffDir, DECISION_FILENAME)

export const writeDecisionRequest = (
  handoffDir: string,
  reason: TGateReason,
  runId: string,
): string => {
  const path = decisionPath(handoffDir)
  writeText(path, renderDecisionRequest(reason, runId))
  return path
}

export type TSelfAnswered = Readonly<{
  activity: string
  question: string
  answer: string
}>

/**
 * Everything this run decided for itself, read back from its own trace.
 *
 * From the trace rather than from an accumulator threaded through the fold:
 * the events are written as they happen, so a run that crashed half way still
 * has the record, and the report cannot drift from what was traced.
 */
export const selfAnsweredIn = (
  run: TRun,
  trust: number,
): readonly TSelfAnswered[] =>
  run.tracer
    .eventsNamed(run.runId, 'self_answered')
    .flatMap((payload) => {
      const entry = payload as Partial<TSelfAnswered> & { trust?: number }
      return entry.question === undefined
        ? []
        : [
            {
              activity: entry.activity ?? '',
              question: entry.question,
              answer: entry.answer ?? '',
            },
          ]
    })
    .filter(() => trust >= TRUST_PROVISIONAL)
