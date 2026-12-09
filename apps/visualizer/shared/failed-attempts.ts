import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { ActivityRun, Event } from './types.ts'

/** Task returns re-execute the writer without replacing its run. */
export const RETURN_GATES: ReadonlySet<string> = new Set([
  'tasks:before',
  'tasks:deliver',
])

export type TFailedCheck = Readonly<{
  gate: string
  items: readonly string[]
}>
export type TFailedAttempt = Readonly<{ checks: readonly TFailedCheck[] }>
export type TFailedAttempts = ReadonlyMap<string, TFailedAttempt>

const payloadSchema = z.object({
  checks: z.unknown().optional(),
  was: z.unknown().optional(),
})
const checkSchema = z.object({ ok: z.literal(false), item: z.string() })

export const deriveFailedAttempts = (
  activityRuns: readonly Readonly<
    Pick<ActivityRun, 'activity_run_id' | 'status' | 'error'>
  >[],
  events: readonly Readonly<
    Pick<Event, 'activity_run_id' | 'type' | 'name' | 'payload_json'>
  >[],
): TFailedAttempts => {
  const failures = events.flatMap((event) => {
    if (!event.activity_run_id) return []
    const gate =
      event.type === 'gate_fail' &&
      !!event.name &&
      !RETURN_GATES.has(event.name)
    const supersession =
      event.type === 'log' && event.name === 'attempt_superseded'
    if (!(gate || supersession)) return []
    const json = safeParseSettlement((): unknown =>
      JSON.parse(event.payload_json ?? '{}'),
    )
    const payload = payloadSchema.safeParse(
      json.status === 'ok' ? json.data : undefined,
    )
    if (!gate && (!payload.success || payload.data.was !== 'fail')) return []
    const checks: readonly unknown[] =
      payload.success && Array.isArray(payload.data.checks)
        ? payload.data.checks
        : []
    const items = checks.flatMap((check) => {
      const parsed = checkSchema.safeParse(check)
      return parsed.success ? [parsed.data.item] : []
    })
    return [
      {
        id: event.activity_run_id,
        checks: gate && event.name ? [{ gate: event.name, items }] : [],
      },
    ]
  })
  return new Map(
    activityRuns.flatMap((run) => {
      if (run.status !== 'superseded') return []
      const matching = failures.filter(({ id }) => id === run.activity_run_id)
      return run.error || matching.length > 0
        ? [
            [
              run.activity_run_id,
              { checks: matching.flatMap(({ checks }) => checks) },
            ] as const,
          ]
        : []
    }),
  )
}
