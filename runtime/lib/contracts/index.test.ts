import { expect, test } from 'bun:test'
import { EXIT, RUN_STOPPED_EVENT, runStopFromPayload } from './index'

test(
  [
    'given the public stop contract',
    'when a stop is parsed',
    'it should expose the event and exit code',
  ].join(', '),
  () => {
    // given
    const payload = {
      cause: 'abort' as const,
      from: 'engineer',
      at: 'now',
      signalled: 1,
      killed: 0,
      survivors: [],
    }
    // when
    const parsed = runStopFromPayload(payload)
    // then
    expect(parsed).toEqual(payload)
    expect(RUN_STOPPED_EVENT).toBe('run_stopped')
    expect(EXIT.STOPPED).toBe(5)
  },
)
