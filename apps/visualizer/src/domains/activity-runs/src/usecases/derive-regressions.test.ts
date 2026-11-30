import { expect, test } from 'bun:test'
import type { EventRow } from '@/domains/events'
import {
  deriveRegressions,
  regressionFor,
  regressionTitle,
  type TRegression,
} from './derive-regressions'

const event = (patch: Partial<EventRow> = {}): EventRow => ({
  rowid: 1,
  event_id: 'e1',
  run_id: 'run',
  activity_run_id: 'build',
  parent_id: '',
  type: 'log',
  name: 'regression',
  payload_json: '{"from":"build","to":"plan","because":"missing tests"}',
  tokens: 0,
  started_at: '',
  ended_at: '',
  ...patch,
})

for (const { name, patch, expected } of [
  {
    name: 'qualified event',
    patch: {},
    expected: [['build', { to: 'plan', because: 'missing tests' }]],
  },
  { name: 'empty id', patch: { activity_run_id: '' }, expected: [] },
  { name: 'legacy absent id', patch: { activity_run_id: null }, expected: [] },
  {
    name: 'refused request',
    patch: { name: 'regression_refused' },
    expected: [],
  },
  {
    name: 'exhausted request',
    patch: { name: 'regression_exhausted' },
    expected: [],
  },
  { name: 'wrong event type', patch: { type: 'error' }, expected: [] },
  { name: 'missing payload', patch: { payload_json: null }, expected: [] },
  { name: 'broken JSON', patch: { payload_json: 'not json' }, expected: [] },
  {
    name: 'missing destination',
    patch: { payload_json: '{"from":"build"}' },
    expected: [],
  },
  {
    name: 'empty destination',
    patch: { payload_json: '{"to":""}' },
    expected: [],
  },
  {
    name: 'non-string destination',
    patch: { payload_json: '{"to":1}' },
    expected: [],
  },
  {
    name: 'no reason',
    patch: { payload_json: '{"to":"plan"}' },
    expected: [['build', { to: 'plan', because: '' }]],
  },
  {
    name: 'non-string reason',
    patch: { payload_json: '{"to":"plan","because":4}' },
    expected: [['build', { to: 'plan', because: '' }]],
  },
] as const) {
  test(
    [
      `given a ${name}`,
      'when deriving regressions',
      'it should return only usable attributed destinations',
    ].join(', '),
    () => {
      // given
      const events = [event(patch)]
      // when
      const actual: readonly (readonly [string, TRegression])[] = [
        ...deriveRegressions(events),
      ]
      // then
      expect(actual).toEqual(expected)
    },
  )
}

test(
  [
    'given repeated Activity names and unordered events',
    'when deriving regressions',
    'it should retain each asker and the highest rowid per asker',
  ].join(', '),
  () => {
    // given
    const events = [
      event({ rowid: 3, payload_json: '{"to":"request","because":"latest"}' }),
      event(),
      event({ rowid: 2, activity_run_id: 'build2' }),
    ]
    // when
    const actual = deriveRegressions(events)
    // then
    expect(actual.size).toBe(2)
    expect(actual.get('build')).toEqual({ to: 'request', because: 'latest' })
    expect(actual.get('build2')).toEqual({
      to: 'plan',
      because: 'missing tests',
    })
  },
)

for (const status of [
  'success',
  'fail',
  'superseded',
  'running',
  'queued',
  null,
] as const) {
  test(
    [
      `given a ${status} asker`,
      'when looking up its regression',
      'it should replace only success',
    ].join(', '),
    () => {
      // given
      const regressions = deriveRegressions([event()])
      // when
      const actual = regressionFor(regressions, {
        activity_run_id: 'build',
        status,
      })
      // then
      expect(actual).toEqual(
        status === 'success'
          ? { to: 'plan', because: 'missing tests' }
          : undefined,
      )
      expect(
        regressionFor(regressions, { activity_run_id: 'absent', status }),
      ).toBeUndefined()
    },
  )
}

test(
  [
    'given a destination and reason',
    'when building hover text',
    'it should name the destination without calling it success',
  ].join(', '),
  () => {
    // given
    const regression = { to: 'plan', because: 'x' }
    // when
    const actual = regressionTitle('build', regression)
    // then
    expect(actual).toBe('build — sent the run back to plan')
  },
)
