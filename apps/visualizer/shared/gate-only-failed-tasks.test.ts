import { expect, test } from 'bun:test'
import { deriveGateOnlyFailedTasks } from './gate-only-failed-tasks'
import type { Event } from './types'

const at = '2026-01-01T00:00:01Z'
const event = (patch: Partial<Event> = {}): Event => ({
  rowid: 4,
  event_id: 'g1',
  run_id: 'run',
  activity_run_id: 'build',
  parent_id: null,
  type: 'gate_fail',
  name: 'tasks:deliver',
  payload_json: JSON.stringify({
    checks: [
      { ok: true, item: 'task lint' },
      { ok: false, item: 'task verify-all' },
    ],
  }),
  tokens: null,
  started_at: at,
  ended_at: null,
  ...patch,
})

for (const { label, events, expected } of [
  {
    label: 'historical delivery failure @SC3 @SC6',
    events: [event()],
    expected: [['task-verdict:g1:1', 'verify-all']],
  },
  ...['tasks', 'tasks:after', 'tasks:before'].map((name) => ({
    label: `task gate ${name} @SC3`,
    events: [event({ name })],
    expected: [['task-verdict:g1:1', 'verify-all']],
  })),
  {
    label: 'repeated unordered verdicts @SC3 @SC6',
    events: [event({ rowid: 9, event_id: 'g2' }), event()],
    expected: [
      ['task-verdict:g1:1', 'verify-all'],
      ['task-verdict:g2:1', 'verify-all'],
    ],
  },
  {
    label: 'multiple failed checks @SC3',
    events: [
      event({
        payload_json:
          '{"checks":[{"ok":false,"item":"task lint"},{"ok":false,"item":"task test"},{"ok":false,"item":""},{"ok":false,"item":3},{}]}',
      }),
    ],
    expected: [
      ['task-verdict:g1:0', 'lint'],
      ['task-verdict:g1:1', 'test'],
    ],
  },
  {
    label: 'modern task verdict @SC3',
    events: [
      event({ rowid: 3, type: 'log', name: 'task_end' }),
      event({ rowid: 5 }),
    ],
    expected: [],
  },
  {
    label: 'runtime upgrade mid-run @SC3',
    events: [
      event({ rowid: 5 }),
      event({ rowid: 9, type: 'log', name: 'task_end' }),
      event({ rowid: 12, event_id: 'g2' }),
    ],
    expected: [['task-verdict:g1:1', 'verify-all']],
  },
  {
    label: 'non-task gate @SC7',
    events: [event({ name: 'files_non_empty' }), event({ type: 'gate_pass' })],
    expected: [],
  },
  {
    label: 'unprefixed task @SC3',
    events: [
      event({ payload_json: '{"checks":[{"ok":false,"item":"tasks"}]}' }),
    ],
    expected: [['task-verdict:g1:0', 'tasks']],
  },
  ...[null, '{not json', '{"checks":{}}', '5'].map((payload_json) => ({
    label: `invalid payload ${payload_json} @SC6`,
    events: [event({ payload_json })],
    expected: [],
  })),
  ...[
    { event_id: '' },
    { started_at: null },
    { started_at: 'not a date' },
    { name: null },
  ].map((patch) => ({
    label: `invalid event ${JSON.stringify(patch)} @SC6`,
    events: [event(patch)],
    expected: [],
  })),
]) {
  test(
    [
      `given ${label}`,
      'when deriving gate-only task blocks',
      'it should order historical failures without duplicating task ends',
    ].join(', '),
    () => {
      // given
      // when
      const actual = deriveGateOnlyFailedTasks(events)
      // then
      expect(
        actual.map((block) => [block.activity_run_id, block.name]),
      ).toEqual(expected)
      for (const block of actual)
        expect(block).toMatchObject({
          status: 'fail',
          kind: 'code',
          run_id: 'run',
          owner: 'pi-crust',
          description: 'repository task',
          seq: null,
          error: null,
          started_at: at,
          ended_at: at,
        })
    },
  )
}
