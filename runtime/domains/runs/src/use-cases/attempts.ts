/**
 * One ceiling: every execution counts against its Activity instance's budget
 * in one run process, including revisions and executions after a return.
 * Execution N happens; execution N+1 does not. Replay spends nothing, and
 * a resumed process counts from zero.
 *
 * The budget is per INSTANCE, not per Activity. A Lifecycle naming `test`
 * twice gives `test` and `test_2` two each, because editing a Lifecycle must
 * not change the behaviour of an instance it did not touch.
 *
 * Human-directed re-execution is not an attempt. A steer and a resume past
 * an answered gate are a person deciding; a replay executes nothing. Only
 * the run's own decisions spend from this.
 */

export type TRefusal = Readonly<{
  instance: string
  attempts: number
  spent: readonly string[]
  asked: string
  account: string
}>

export type TAttemptLedger = Readonly<{
  refusal: (
    instance: string,
    attempts: number,
    asked: string,
  ) => TRefusal | undefined
  /** Record one autonomous execution. Returns the attempt number it is. */
  spend: (instance: string, cause: string) => number
  /** How many attempts this instance has already spent. */
  spent: (instance: string) => number
  /** Every cause that spent this instance's budget, in order. */
  causes: (instance: string) => readonly string[]
}>

/** The first attempt is an attempt. It is recorded with this reason. */
export const FIRST_ATTEMPT = 'first attempt'

export const attemptLedger = (
  /**
   * Attempts already on the record, by instance name.
   *
   * A run joined with `--run-id` and no `--resume` re-runs the same trace,
   * so it is handed what that trace already spent (`spentAlready`). An
   * explicit `--resume` is handed none of it (`ledgerSeed`): it is a
   * person deciding to go again, which this file already treats as not an
   * attempt, and a budget pre-spent by the process that already failed
   * would leave the first gate failure with nowhere to go. Steered
   * Activity Runs are left out by the caller either way, because a person
   * asking for the work again is not the run deciding to.
   */
  seed: readonly string[] = [],
): TAttemptLedger => {
  const ledger = new Map<string, readonly string[]>()
  for (const instance of seed) {
    ledger.set(instance, [
      ...(ledger.get(instance) ?? []),
      'an earlier run of this session',
    ])
  }
  const causes = (instance: string): readonly string[] =>
    ledger.get(instance) ?? []

  return {
    causes,
    refusal: (instance, attempts, asked) => {
      const spent = causes(instance)
      return spent.length >= attempts
        ? {
            instance,
            attempts,
            spent,
            asked,
            account: [
              `'${instance}' has used all ${attempts} of its attempts:`,
              ...spent.map((cause, at) => `  ${at + 1}. ${cause}`),
              `asked for another: ${asked}`,
            ].join('\n'),
          }
        : undefined
    },
    spent: (instance) => causes(instance).length,
    spend: (instance, cause) => {
      const next = [...causes(instance), cause]
      ledger.set(instance, next)

      return next.length
    },
  }
}

/** A ledger on which the alias reads and writes the instance's account. */
export const chargedTo =
  (ledger: TAttemptLedger) =>
  (alias: string, instance: string): TAttemptLedger => {
    const account = (name: string) => (name === alias ? instance : name)
    return {
      spend: (name, cause) => ledger.spend(account(name), cause),
      spent: (name) => ledger.spent(account(name)),
      causes: (name) => ledger.causes(account(name)),
      refusal: (name, attempts, asked) =>
        ledger.refusal(account(name), attempts, asked),
    }
  }

export const downstreamCause = (to: string): string =>
  `executed again because the run returned to '${to}'`

export const reReviewCause = (round: number): string =>
  `judged again after revise round ${round}`

/** Why an Activity is running again, in the words the report will use. */
export const gateCause = (violations: readonly string[]): string =>
  `gate failure: ${violations.join('; ')}`

export const regressionCause = (from: string, because: string): string =>
  `sent back by '${from}': ${because}`

export const taskCause = (
  moment: 'deliver' | 'before',
  tasks: readonly string[],
): string => `${moment} task(s) failed: ${tasks.join(', ')}`

export const reviseCause = (round: number): string =>
  `revise round ${round} after a review that did not approve`
