import { expect, test } from 'bun:test'
import {
  EXIT,
  RUN_END_STATUSES,
  RUN_ENDED_EVENT,
  RUN_STOPPED_EVENT,
  runEndFromPayload,
  runStopFromPayload,
} from './index'

test(
  [
    'given the public end contract',
    'when imported',
    'it should expose statuses and parsing',
  ].join(', '),
  () => {
    // given
    const payload = { status: 'stopped' as const, from: 'engineer', at: 'now' }
    // when
    const parsed = runEndFromPayload(payload)
    // then
    expect(parsed).toEqual(payload)
    expect(RUN_ENDED_EVENT).toBe('run_ended')
    expect(RUN_END_STATUSES).toEqual(['success', 'fail', 'stopped'])
  },
)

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
