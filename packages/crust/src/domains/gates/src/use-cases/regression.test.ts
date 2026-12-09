import { expect, test } from 'bun:test'
import type { TRegressionRecord } from './regression'
import { regressionNote, regressionVerdict } from './regression'

const chain = ['identify', 'conceptualize', 'design', 'build', 'review']

const verdict = (
  fields: Partial<Parameters<typeof regressionVerdict>[0]>,
): ReturnType<typeof regressionVerdict> =>
  regressionVerdict({
    request: undefined,
    names: chain,
    askedAt: 2,
    ...fields,
  })

test(
  [
    'given use-cases/regression::regressionVerdict',
    'when a POC disproves the architecture it was testing',
    'it should send the run back to the stage that proposed it',
  ].join(', '),
  () => {
    // given
    const request = {
      activity: 'conceptualize',
      because: 'the queue cannot preserve order across partitions; measured',
    }

    // when
    const actual = verdict({ request })

    // then — the whole point of a cheap experiment is being allowed to act on
    // a negative result, rather than carrying it forward into a build
    expect(actual).toEqual({ kind: 'regress', to: 'conceptualize', index: 1 })
  },
)

test(
  [
    'given use-cases/regression::regressionVerdict',
    'when no stage asked to go back',
    'it should say so, which is the ordinary answer',
  ].join(', '),
  () => {
    // given
    const request = undefined

    // when
    const actual = verdict({ request })

    // then
    expect(actual.kind).toBe('none')
  },
)

test(
  [
    'given use-cases/regression::regressionVerdict',
    'when a stage asks to return to one this chain does not run',
    'it should refuse and say what the chain does run',
  ].join(', '),
  () => {
    // given a chain composed without `design`
    const request = { activity: 'deploy', because: 'the schema is wrong' }

    // when
    const actual = verdict({ request })

    // then
    expect(actual.kind).toBe('refused')
    expect(actual.kind === 'refused' ? actual.reason : '').toContain('does not')
  },
)

test(
  [
    'given use-cases/regression::regressionVerdict',
    'when a stage asks to go FORWARD',
    'it should refuse, because that is just the next activity',
  ].join(', '),
  () => {
    // given a stage at index 2 pointing at `build` (index 3) — in the chain,
    // but not earlier than where the request is being asked
    const request = { activity: 'build', because: 'run the checks first' }

    // when
    const actual = verdict({ request })

    // then
    expect(actual.kind).toBe('refused')
  },
)

test(
  [
    'given use-cases/regression::regressionNote',
    'when a regression record is rendered for the trace',
    'it should read as one line naming who sent it back, where, and why',
  ].join(', '),
  () => {
    // given
    const record: TRegressionRecord = {
      from: 'build',
      to: 'design',
      because: 'the schema cannot represent the case',
    }

    // when
    const actual = regressionNote(record)

    // then
    expect(actual).toEqual(
      'build sent the run back to design: the schema cannot represent the case',
    )
  },
)
