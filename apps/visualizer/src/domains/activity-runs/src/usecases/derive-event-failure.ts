import type { EventRow } from '@/domains/events'
import { parseToolCall } from '@/domains/events'

/**
 * Whether an event records a failure: an `error`, a `gate_fail`, or a tool
 * call whose record carries `ok: false`. A tool call whose record carries no
 * `ok` flag, as records written before the flag existed do, is not a failure.
 */
export const deriveEventFailure = (event: Readonly<EventRow>): boolean =>
  event.type === 'error' ||
  event.type === 'gate_fail' ||
  (event.type === 'tool_call' && parseToolCall(event)?.ok === false)
