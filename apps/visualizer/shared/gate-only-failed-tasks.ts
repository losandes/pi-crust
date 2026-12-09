import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { ActivityRun, Event } from './types.ts'

/** Gate names under which a repository-task verdict is recorded. */
export const TASK_GATES: ReadonlySet<string> = new Set([
  'tasks',
  'tasks:after',
  'tasks:before',
  'tasks:deliver',
])
const payloadSchema = z.object({ checks: z.array(z.unknown()) })
const checkSchema = z.object({ ok: z.literal(false), item: z.string().min(1) })

/** Task verdicts recorded before this run's first task_end event. */
export const deriveGateOnlyFailedTasks = (
  events: readonly Readonly<Event>[],
): readonly ActivityRun[] => {
  const firstEnd = Math.min(
    ...events
      .filter((event) => event.type === 'log' && event.name === 'task_end')
      .map((event) => event.rowid),
  )
  return events
    .toSorted((a, b) => a.rowid - b.rowid)
    .flatMap<ActivityRun>((event) => {
      if (
        event.type !== 'gate_fail' ||
        !TASK_GATES.has(event.name ?? '') ||
        !event.event_id ||
        !Number.isFinite(Date.parse(event.started_at ?? '')) ||
        firstEnd < event.rowid
      )
        return []
      const json = safeParseSettlement((): unknown =>
        JSON.parse(event.payload_json ?? '{}'),
      )
      if (json.status === 'error') return []
      const payload = payloadSchema.safeParse(json.data)
      if (!payload.success) return []
      return payload.data.checks.flatMap((check, index) => {
        const parsed = checkSchema.safeParse(check)
        if (!parsed.success) return []
        const { item } = parsed.data
        return [
          {
            activity_run_id: `task-verdict:${event.event_id}:${index}`,
            run_id: event.run_id,
            seq: null,
            name: item.startsWith('task ') ? item.slice(5) : item,
            kind: 'code',
            owner: 'pi-crust',
            description: 'repository task',
            status: 'fail',
            error: null,
            started_at: event.started_at,
            ended_at: event.started_at,
          },
        ]
      })
    })
}
