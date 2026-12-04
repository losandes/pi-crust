import { expect, test } from 'bun:test'
import type { EventRow } from '@/domains/events'
import type { ActivityRun } from '../typedefs/activity-run'
import {
  deriveEngineerActions,
  engineerMessageOf,
  isEngineerReject,
} from './derive-engineer-actions'

const event = (overrides: Partial<EventRow> = {}): EventRow => ({
  rowid: 1,
  event_id: 'e1',
  run_id: 'run',
  activity_run_id: '',
  parent_id: '',
  type: 'log',
  name: 'engineer_action',
  payload_json: JSON.stringify({
    action: 'answer',
    text: 'my words\nsecond paragraph',
    from: 'alice',
    activity: 'plan',
  }),
  tokens: 0,
  started_at: '2026-01-01T00:00:00.000Z',
  ended_at: '',
  ...overrides,
})
const request: ActivityRun = {
  activity_run_id: 'request',
  run_id: 'run',
  seq: 0,
  name: 'request',
  kind: 'engineer',
  owner: 'alice',
  description: '',
  status: 'success',
  error: '',
  started_at: '2026-01-01T00:00:00.000Z',
  ended_at: '',
}
test(
  [
    'given named and unnamed engineer rejects',
    'when deriving the action and its marker',
    'it should name the reviser when recorded and distinguish an agent named reject',
  ].join(', '),
  () => {
    // given
    const rows = ['', 'build'].map((activity) =>
      event({
        payload_json: JSON.stringify({
          action: 'reject',
          text: 'repair',
          activity,
        }),
      }),
    )
    // when
    const blocks = rows.flatMap((row) => deriveEngineerActions([row]))
    // then
    expect(blocks.map((block) => block.description)).toEqual([
      'rejected the work and sent it back',
      'rejected the work and sent build back',
    ])
    expect(blocks.every(isEngineerReject)).toBe(true)
    expect(isEngineerReject({ kind: 'engineer', name: 'approve' })).toBe(false)
    expect(isEngineerReject({ kind: 'agent', name: 'reject' })).toBe(false)
  },
)

const descriptions = {
  approve: 'approved the run to continue',
  reject: 'rejected the work and sent plan back',
  answer: 'answered the question',
  resume: 'resumed the run',
  abort: 'aborted the run',
  steer: 'sent the run back to plan',
  end: 'ended the run',
  message: 'sent a message to the working agent',
  amend: 'asked plan to amend its document',
}
for (const [action, description] of Object.entries(descriptions)) {
  test(
    [
      `given a recorded ${action}`,
      'when deriving the engineer block and message',
      'it should retain identity, action, sender, time and words',
    ].join(', '),
    () => {
      // given
      const row = event({
        payload_json: JSON.stringify({
          action,
          text: 'my words\nsecond paragraph',
          from: 'alice',
          activity: 'plan',
        }),
      })
      // when
      const blocks = deriveEngineerActions([row])
      const block = blocks[0]
      // then
      expect(blocks).toHaveLength(1)
      expect(block).toMatchObject({
        activity_run_id: 'engineer:e1',
        run_id: 'run',
        name: action,
        kind: 'engineer',
        owner: 'alice',
        status: 'success',
        description,
        started_at: row.started_at,
      })
      if (block === undefined) throw new Error('Missing derived block')
      expect(engineerMessageOf(block, [row])).toEqual({
        from: 'alice',
        label: action,
        at: Date.parse(row.started_at ?? ''),
        text: 'my words\nsecond paragraph',
      })
    },
  )
}
for (const overrides of [
  { type: 'consult' as const },
  { name: 'inbox_steer' },
  { name: 'inbox_follow_up' },
  { name: 'inbox_abort' },
  { name: 'steering_applied' },
  { name: 'developer_note' },
  { name: 'steer' },
  { name: 'consult' },
  { started_at: 'invalid' },
  { payload_json: 'not json' },
  { payload_json: '{}' },
  { payload_json: '{"action":"unknown","text":"words"}' },
]) {
  test(
    [
      `given an unrelated or malformed event ${JSON.stringify(overrides)}`,
      'when deriving engineer actions',
      'it should ignore the event',
    ].join(', '),
    () => {
      // given
      // when
      const actual = deriveEngineerActions([event(overrides)])
      // then
      expect(actual).toEqual([])
    },
  )
}
for (const action of ['steer', 'amend', 'resume'] as const) {
  test(
    [
      `given a ${action} with blank words and no optional fields`,
      'when deriving its message',
      'it should describe the action with a fallback sender',
    ].join(', '),
    () => {
      // given
      const row = event({
        payload_json: JSON.stringify({ action, text: '  ' }),
      })
      const block = deriveEngineerActions([row])[0]
      if (block === undefined) throw new Error('Missing block')
      // when
      const actual = engineerMessageOf(block, [row])
      // then
      expect(actual?.from).toBe('engineer')
      expect(actual?.text).toBe(
        action === 'steer'
          ? 'sent the run back to an earlier activity'
          : action === 'amend'
            ? 'asked an activity to amend its document'
            : 'resumed the run',
      )
      expect(engineerMessageOf(block, [])?.text).toBe(block.description ?? '')
    },
  )
}

test(
  [
    'given historical request events mixed with other activities',
    'when resolving the request message',
    'it should preserve the request text from only that activity',
  ].join(', '),
  () => {
    // given
    const rows = [
      event({ activity_run_id: 'other', payload_json: '{"input":"wrong"}' }),
      event({
        activity_run_id: 'request',
        payload_json: JSON.stringify({
          input: 'full request\n\nnext paragraph',
        }),
      }),
    ]
    // when
    const actual = engineerMessageOf(request, rows)
    // then
    expect(actual?.text).toBe('full request\n\nnext paragraph')
    expect(
      engineerMessageOf({ ...request, kind: 'code' }, rows),
    ).toBeUndefined()
    expect(
      engineerMessageOf(
        { ...request, owner: '', name: null, started_at: null },
        [],
      ),
    ).toEqual({
      from: 'engineer',
      label: 'request',
      at: Number.NaN,
      text: 'no request text was recorded for this run',
    })
  },
)

test(
  [
    'given engineer events out of row order',
    'when deriving the chart blocks',
    'it should return them in row order without mutating inputs',
  ].join(', '),
  () => {
    // given
    const rows = [event({ rowid: 2, event_id: 'later' }), event()]
    // when
    const actual = deriveEngineerActions(rows)
    // then
    expect(actual.map((block) => block.activity_run_id)).toEqual([
      'engineer:e1',
      'engineer:later',
    ])
    expect(rows[0]?.rowid).toBe(2)
  },
)
