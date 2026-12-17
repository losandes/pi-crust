import { expect, test } from 'bun:test'
import {
  EXIT,
  RUN_END_STATUSES,
  runEndFromPayload,
  runStopFromPayload,
} from './run-state'

for (const status of RUN_END_STATUSES) {
  test(
    [
      `given an end as ${status}`,
      `when parsed`,
      `it should retain the decision`,
    ].join(', '),
    () => {
      // given
      const payload = { status, from: 'engineer', at: 'now' }
      // when
      const parsed = runEndFromPayload(payload)
      // then
      expect(parsed).toEqual(payload)
    },
  )
}
for (const payload of [
  { status: 'running', from: 'engineer', at: 'now' },
  { status: 'stopped', at: 'now' },
]) {
  test(
    [
      `given an invalid end ${JSON.stringify(payload)}`,
      `when parsed`,
      `it should return undefined`,
    ].join(', '),
    () => {
      // given
      // when
      const parsed = runEndFromPayload(payload)
      // then
      expect(parsed).toBeUndefined()
    },
  )
}

for (const cause of ['abort', 'SIGTERM', 'SIGINT'] as const) {
  test(
    [
      `given a ${cause} stop`,
      'when its payload is parsed',
      'it should retain the stop and stable exit codes',
    ].join(', '),
    () => {
      // given
      const payload = {
        cause,
        from: 'engineer',
        at: '2026-12-02',
        signalled: 2,
        killed: 1,
        survivors: [3],
      }
      // when
      const parsed = runStopFromPayload(payload)
      // then
      expect(parsed).toEqual(payload)
      expect(EXIT).toEqual({
        SUCCESS: 0,
        FAILED: 1,
        USAGE: 2,
        WAITING: 3,
        RUNNING: 4,
        STOPPED: 5,
      })
    },
  )
}
for (const payload of [
  {},
  { cause: 'other' },
  { cause: 'abort', from: '', signalled: 0, killed: 0, survivors: [] },
]) {
  test(
    [
      `given an invalid stop payload ${JSON.stringify(payload)}`,
      'when parsed',
      'it should return undefined',
    ].join(', '),
    () => {
      // given
      // when
      const parsed = runStopFromPayload(payload)
      // then
      expect(parsed).toBeUndefined()
    },
  )
}
