import { expect, test } from 'bun:test'
import {
  attemptLedger,
  chargedTo,
  downstreamCause,
  FIRST_ATTEMPT,
  gateCause,
  regressionCause,
  reReviewCause,
  reviseCause,
} from './attempts'

test(
  [
    'given use-cases/attempts::attemptLedger',
    'when the same instance runs again',
    'it should count the first run as an attempt, because every execution costs',
  ].join(', '),
  () => {
    // given
    const given = attemptLedger()

    // when
    given.spend('build', FIRST_ATTEMPT)
    given.spend('build', gateCause(['checks: bun test exited 1']))

    // then
    expect(given.spent('build')).toEqual(2)
    expect(given.refusal('build', 2, 'again')?.instance).toBe('build')
  },
)

test(
  [
    'given use-cases/attempts::attemptLedger',
    'when a Lifecycle names one Activity twice',
    'it should budget the two instances separately',
  ].join(', '),
  () => {
    // given — each place in a Lifecycle owns its budget
    const given = attemptLedger()

    // when
    given.spend('test', FIRST_ATTEMPT)
    given.spend('test', gateCause(['diff_matches_claims: a file is missing']))

    // then
    expect(given.refusal('test', 2, 'again')?.instance).toBe('test')
    expect(given.refusal('test_2', 2, 'again')).toBeUndefined()
  },
)

test(
  [
    'given use-cases/attempts::attemptLedger',
    'when the budget is exhausted',
    'it should report every cause that spent it, not only the count',
  ].join(', '),
  () => {
    // given — one number explains nothing to the person being asked
    const given = attemptLedger()
    given.spend('build', FIRST_ATTEMPT)
    given.spend('build', gateCause(['checks: bun test exited 1']))
    given.spend('build', regressionCause('review', 'the plan is wrong'))

    // when
    const actual = given.refusal('build', 3, 'again')?.account ?? ''

    // then
    expect(actual).toContain("'build' has used all 3 of its attempts:")
    expect(actual).toContain('1. first attempt')
    expect(actual).toContain('2. gate failure: checks: bun test exited 1')
    expect(actual).toContain("3. sent back by 'review': the plan is wrong")
  },
)

test(
  [
    'given use-cases/attempts::attemptLedger',
    'when joining a session without resuming',
    'it should start from what that session already spent',
  ].join(', '),
  () => {
    // given — the Activity Runs already on this run's record
    const given = attemptLedger(['build', 'build', 'plan'])

    // when
    const actual = given.refusal('build', 2, 'again')

    // then
    expect(actual?.spent).toHaveLength(2)
    expect(given.spent('plan')).toBe(1)
  },
)

test(
  [
    'given use-cases/attempts::attemptLedger',
    'when nothing of this instance has run',
    'it should have its whole budget, because a replay executes nothing',
  ].join(', '),
  () => {
    // given — a resume past an answered gate replays; it does not re-execute
    const given = attemptLedger([])

    // when
    const actual = given.refusal('review', 2, 'again')

    // then
    expect(actual).toBeUndefined()
    expect(given.causes('review')).toEqual([])
  },
)

test(
  [
    'given a budget of three',
    'when asking below and at the ceiling',
    'it should refuse only at the ceiling with the complete account',
  ].join(', '),
  () => {
    // given
    const ledger = attemptLedger()
    ledger.spend('plan', FIRST_ATTEMPT)
    ledger.spend('plan', reviseCause(1))

    // when
    const allowed = ledger.refusal('plan', 3, 'another execution')
    ledger.spend('plan', regressionCause('build', 'the probe disproved it'))
    const refused = ledger.refusal(
      'plan',
      3,
      regressionCause('build', 'still wrong'),
    )

    // then
    expect(allowed).toBeUndefined()
    expect(refused).toEqual({
      instance: 'plan',
      attempts: 3,
      spent: ledger.causes('plan'),
      asked: "sent back by 'build': still wrong",
      account: [
        "'plan' has used all 3 of its attempts:",
        '  1. first attempt',
        '  2. revise round 1 after a review that did not approve',
        "  3. sent back by 'build': the probe disproved it",
        "asked for another: sent back by 'build': still wrong",
      ].join('\n'),
    })
  },
)

test(
  [
    'given an alias charged to a writer',
    'when spending and refusing through the alias',
    'it should share the writer account and leave other accounts alone',
  ].join(', '),
  () => {
    // given
    const ledger = attemptLedger()
    const view = chargedTo(ledger)('revise-plan', 'plan')
    ledger.spend('plan', FIRST_ATTEMPT)

    // when
    view.spend('revise-plan', reviseCause(1))
    view.spend('review', FIRST_ATTEMPT)
    const refused = view.refusal('revise-plan', 2, reviseCause(2))

    // then
    expect(downstreamCause('plan')).toBe(
      "executed again because the run returned to 'plan'",
    )
    expect(reReviewCause(2)).toBe('judged again after revise round 2')
    expect(view.spent('revise-plan')).toBe(2)
    expect(view.causes('revise-plan')).toEqual(ledger.causes('plan'))
    expect(refused?.instance).toBe('plan')
    expect(refused?.account).toStartWith(
      "'plan' has used all 2 of its attempts:",
    )
    expect(view.spent('review')).toBe(1)
    expect(view.causes('review')).toEqual([FIRST_ATTEMPT])
    expect(view.refusal('review', 2, 'again')).toBeUndefined()
    expect(ledger.spent('revise-plan')).toBe(0)
  },
)

test(
  [
    'given use-cases/attempts::reviseCause',
    'when a revise round spends from the budget',
    'it should say so in the words the exhaustion report uses',
  ].join(', '),
  () => {
    // given
    const given = 2

    // when
    const actual = reviseCause(given)

    // then
    expect(actual).toEqual('revise round 2 after a review that did not approve')
  },
)
