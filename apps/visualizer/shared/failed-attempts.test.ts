import { expect, test } from 'bun:test'
import { deriveFailedAttempts, type TFailedAttempt } from './failed-attempts'
import type { ActivityRun, Event } from './types'

const run = (patch: Partial<ActivityRun> = {}) => ({
  activity_run_id: 'a',
  status: 'superseded' as const,
  error: '',
  ...patch,
})
const event = (patch: Partial<Event> = {}) => ({
  activity_run_id: 'a',
  type: 'gate_fail' as const,
  name: 'tasks',
  payload_json: JSON.stringify({
    checks: [
      { ok: true, item: 'task lint' },
      { ok: false, item: 'task test' },
      { ok: false, item: 2 },
      {},
    ],
  }),
  ...patch,
})

for (const { label, runs, events, expected } of [
  {
    label: 'task check failure @SC1 @SC5',
    runs: [run()],
    events: [event()],
    expected: [
      ['a', { checks: [{ gate: 'tasks', items: ['task test'] }] }],
    ] satisfies [string, TFailedAttempt][],
  },
  {
    label: 'after task @SC1',
    runs: [run()],
    events: [event({ name: 'tasks:after', payload_json: '{}' })],
    expected: [
      ['a', { checks: [{ gate: 'tasks:after', items: [] }] }],
    ] satisfies [string, TFailedAttempt][],
  },
  ...[null, '{not json', '5', '{"checks":{}}'].map((payload_json) => ({
    label: `missing checks ${payload_json} @SC1 @SC6`,
    runs: [run()],
    events: [event({ name: 'diff_matches_claims', payload_json })],
    expected: [
      ['a', { checks: [{ gate: 'diff_matches_claims', items: [] }] }],
    ] satisfies [string, TFailedAttempt][],
  })),
  {
    label: 'ordered gates @SC5',
    runs: [run()],
    events: [event(), event({ name: 'files_non_empty' })],
    expected: [
      [
        'a',
        {
          checks: [
            { gate: 'tasks', items: ['task test'] },
            { gate: 'files_non_empty', items: ['task test'] },
          ],
        },
      ],
    ] satisfies [string, TFailedAttempt][],
  },
  {
    label: 'failed output @SC2',
    runs: [run({ error: 'plan never produced valid PlanOutput JSON' })],
    events: [],
    expected: [['a', { checks: [] }]] satisfies [string, TFailedAttempt][],
  },
  ...['', null].map((error) => ({
    label: `no error ${error} @SC7`,
    runs: [run({ error })],
    events: [],
    expected: [],
  })),
  ...['tasks:deliver', 'tasks:before', '', null].map((name) => ({
    label: `non-replacing gate ${name} @SC7 @SC6`,
    runs: [run()],
    events: [event({ name })],
    expected: [],
  })),
  ...['', null, 'other'].map((activity_run_id) => ({
    label: `unrelated id ${activity_run_id} @SC6 @SC7`,
    runs: [run()],
    events: [event({ activity_run_id })],
    expected: [],
  })),
  {
    label: 'passing gate @SC7',
    runs: [run()],
    events: [event({ type: 'gate_pass' })],
    expected: [],
  },
  ...['success', 'fail'].map((status) => ({
    label: `standing ${status} @SC7`,
    runs: [run({ status: status as ActivityRun['status'], error: 'error' })],
    events: [event()],
    expected: [],
  })),
  ...['{"was":"fail"}', '{"was":"fail","checks":3}'].map((payload_json) => ({
    label: `errorless failed supersession ${payload_json} @SC2`,
    runs: [run({ error: null })],
    events: [event({ type: 'log', name: 'attempt_superseded', payload_json })],
    expected: [['a', { checks: [] }]] satisfies [string, TFailedAttempt][],
  })),
  ...['{"was":"running"}', null, '{not json'].map((payload_json) => ({
    label: `nonfailed supersession ${payload_json} @SC7`,
    runs: [run()],
    events: [event({ type: 'log', name: 'attempt_superseded', payload_json })],
    expected: [],
  })),
  {
    label: 'unrelated supersession @SC7',
    runs: [run()],
    events: [
      event({
        type: 'log',
        name: 'attempt_superseded',
        activity_run_id: 'other',
        payload_json: '{"was":"fail"}',
      }),
      event({ type: 'log', name: 'other', payload_json: '{"was":"fail"}' }),
    ],
    expected: [],
  },
]) {
  test(
    [
      `given ${label}`,
      'when deriving failed attempts',
      'it should retain only replaced failures and their checks',
    ].join(', '),
    () => {
      // given
      // when
      const actual = deriveFailedAttempts(runs, events)
      // then
      expect([...actual]).toEqual(expected)
    },
  )
}
