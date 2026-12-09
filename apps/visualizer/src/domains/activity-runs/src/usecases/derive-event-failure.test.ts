import { expect, test } from 'bun:test'
import type { EventRow } from '@/domains/events'
import { deriveEventFailure } from './derive-event-failure'

const event = (overrides: Readonly<Partial<EventRow>> = {}): EventRow => ({
  rowid: 1,
  event_id: 'event-failure-1',
  run_id: 'event-failure',
  activity_run_id: 'event-failure-build',
  parent_id: '',
  type: 'log',
  name: 'event-1',
  payload_json: '',
  tokens: 0,
  started_at: '2026-12-03T15:40:00Z',
  ended_at: '',
  ...overrides,
})

for (const { name, type, payload_json, expected } of [
  { name: 'an error event', type: 'error', payload_json: '', expected: true },
  {
    name: 'a failed gate',
    type: 'gate_fail',
    payload_json: '',
    expected: true,
  },
  {
    name: 'a tool call recorded as failed',
    type: 'tool_call',
    payload_json: '{"tool":"bash","ok":false}',
    expected: true,
  },
  {
    name: 'a tool call recorded as successful',
    type: 'tool_call',
    payload_json: '{"tool":"read","ok":true}',
    expected: false,
  },
  {
    name: 'a tool call with no success flag',
    type: 'tool_call',
    payload_json: '{"tool":"read"}',
    expected: false,
  },
  {
    name: 'a tool call with an empty record',
    type: 'tool_call',
    payload_json: '',
    expected: false,
  },
  {
    name: 'a tool call whose record is not JSON',
    type: 'tool_call',
    payload_json: 'not json',
    expected: false,
  },
  {
    name: 'a tool call whose record is a JSON string',
    type: 'tool_call',
    payload_json: '"legacy tool payload"',
    expected: false,
  },
  {
    name: 'a tool call whose record names no tool',
    type: 'tool_call',
    payload_json: '{"ok":false}',
    expected: false,
  },
  {
    name: 'a log whose record carries a false success flag',
    type: 'log',
    payload_json: '{"ok":false}',
    expected: false,
  },
  {
    name: 'an agent_start event',
    type: 'agent_start',
    payload_json: '',
    expected: false,
  },
  {
    name: 'an agent_end event',
    type: 'agent_end',
    payload_json: '',
    expected: false,
  },
  {
    name: 'a handoff event',
    type: 'handoff',
    payload_json: '',
    expected: false,
  },
  {
    name: 'a passed gate',
    type: 'gate_pass',
    payload_json: '',
    expected: false,
  },
  { name: 'a log event', type: 'log', payload_json: '', expected: false },
  {
    name: 'an activity_run_start event',
    type: 'activity_run_start',
    payload_json: '',
    expected: false,
  },
  {
    name: 'an activity_run_end event',
    type: 'activity_run_end',
    payload_json: '',
    expected: false,
  },
  {
    name: 'an event with no type',
    type: JSON.parse('null'),
    payload_json: '',
    expected: false,
  },
] as const) {
  test(
    [
      `given ${name}`,
      'when deriving whether the event records a failure',
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      const input = event({ type, payload_json })

      // when
      const actual = deriveEventFailure(input)

      // then
      expect(actual).toBe(expected)
    },
  )
}
