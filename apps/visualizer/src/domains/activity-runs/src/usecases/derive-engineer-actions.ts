import { safeParseSettlement, settledOr } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { EventRow } from '@/domains/events'
import { ts } from '@/lib/format'
import type { ActivityRun } from '../typedefs/activity-run'
import { requestText } from './activity-run-facts'

export const isEngineerReject = (
  activityRun: Readonly<Pick<ActivityRun, 'kind' | 'name'>>,
): boolean => activityRun.kind === 'engineer' && activityRun.name === 'reject'

export const ENGINEER_BLOCK_PREFIX = 'engineer:'
const EVENT_NAME = 'engineer_action'
const payloadSchema = z.object({
  action: z.enum([
    'approve',
    'reject',
    'answer',
    'end',
    'message',
    'resume',
    'steer',
    'amend',
    'abort',
  ]),
  text: z.string(),
  activity: z.string().default(''),
  from: z.string().default(''),
})
const payloadOf = (event: EventRow) =>
  settledOr(
    safeParseSettlement(() =>
      payloadSchema.parse(JSON.parse(event.payload_json ?? '')),
    ),
    undefined,
  )
const statedAction = (
  action: z.infer<typeof payloadSchema>['action'],
  activity: string,
): string =>
  ({
    approve: 'approved the run to continue',
    reject:
      activity === ''
        ? 'rejected the work and sent it back'
        : `rejected the work and sent ${activity} back`,
    answer: 'answered the question',
    end: 'ended the run',
    message: 'sent a message to the working agent',
    resume: 'resumed the run',
    abort: 'aborted the run',
    steer:
      activity === ''
        ? 'sent the run back to an earlier activity'
        : `sent the run back to ${activity}`,
    amend:
      activity === ''
        ? 'asked an activity to amend its document'
        : `asked ${activity} to amend its document`,
  })[action]

export type TEngineerMessage = Readonly<{
  from: string
  label: string
  /** Epoch milliseconds; NaN when the block has no start time. */
  at: number
  text: string
}>

export const deriveEngineerActions = (
  events: readonly EventRow[],
): readonly ActivityRun[] =>
  events
    .toSorted((a, b) => a.rowid - b.rowid)
    .flatMap((event): readonly ActivityRun[] => {
      if (
        event.type !== 'log' ||
        event.name !== EVENT_NAME ||
        !Number.isFinite(ts(event.started_at))
      )
        return []
      const payload = payloadOf(event)
      if (payload === undefined) return []
      // ActivityRun is the trace wire contract, whose absent fields use null.
      return [
        {
          activity_run_id: `${ENGINEER_BLOCK_PREFIX}${event.event_id}`,
          run_id: event.run_id,
          seq: null,
          name: payload.action,
          kind: 'engineer',
          owner: payload.from === '' ? null : payload.from,
          description: statedAction(payload.action, payload.activity),
          status: 'success',
          error: null,
          started_at: event.started_at,
          ended_at: null,
        },
      ]
    })

export const engineerMessageOf = (
  activityRun: Readonly<ActivityRun>,
  events: readonly EventRow[],
): TEngineerMessage | undefined => {
  if (activityRun.kind !== 'engineer') return undefined
  const derived = activityRun.activity_run_id.startsWith(ENGINEER_BLOCK_PREFIX)
  const event = derived
    ? events.find(
        (row) =>
          row.event_id ===
          activityRun.activity_run_id.slice(ENGINEER_BLOCK_PREFIX.length),
      )
    : undefined
  const text = event === undefined ? undefined : payloadOf(event)?.text
  return {
    from: activityRun.owner || 'engineer',
    label: activityRun.name ?? 'request',
    at: ts(activityRun.started_at),
    text: derived
      ? text?.trim()
        ? text
        : (activityRun.description ?? '')
      : (requestText(
          activityRun,
          events.filter(
            (row) => row.activity_run_id === activityRun.activity_run_id,
          ),
        ) ?? 'no request text was recorded for this run'),
  }
}
