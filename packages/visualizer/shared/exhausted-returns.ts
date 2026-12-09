import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { TRegressions } from './regressions.ts'
import type { ActivityRun, Event } from './types.ts'

export const EXHAUSTED_RETURN_DESCRIPTION = 'did not run — no attempts left'

export type TExhaustedReturn = Readonly<{
  /** A chart block derived from an event, not a persisted Activity Run. */
  block: ActivityRun
  from: string
  because: string
  /** Undefined on events recorded before the runtime recorded the budget. */
  budget: Readonly<{ attempts: number; spent: readonly string[] }> | undefined
}>

const payloadSchema = z.object({
  from: z.string().min(1),
  attempts: z.unknown().optional(),
  spent: z.unknown().optional(),
})

const latestRun = (
  activityRuns: readonly ActivityRun[],
  runId: string,
  name: string,
  at: number,
): ActivityRun | undefined =>
  activityRuns
    .filter(
      (run) =>
        run.run_id === runId &&
        run.name === name &&
        Number.isFinite(Date.parse(run.started_at ?? '')) &&
        Date.parse(run.started_at ?? '') <= at,
    )
    .toSorted(
      (a, b) =>
        Date.parse(b.started_at ?? '') - Date.parse(a.started_at ?? '') ||
        (b.seq ?? 0) - (a.seq ?? 0),
    )
    .at(0)

export const deriveExhaustedReturns = (
  events: readonly Event[],
  regressions: TRegressions,
  activityRuns: readonly ActivityRun[],
): readonly TExhaustedReturn[] =>
  events
    .toSorted((a, b) => a.rowid - b.rowid)
    .flatMap<TExhaustedReturn>((event) => {
      if (event.type !== 'log' || event.name !== 'regression_exhausted')
        return []
      const at = Date.parse(event.started_at ?? '')
      if (!Number.isFinite(at)) return []
      const json = safeParseSettlement((): unknown =>
        JSON.parse(event.payload_json ?? '{}'),
      )
      if (json.status === 'error') return []
      const payload = payloadSchema.safeParse(json.data)
      if (!payload.success || payload.data.from.startsWith('tasks:')) return []
      const { from, attempts, spent } = payload.data
      const asker = latestRun(activityRuns, event.run_id, from, at)
      const regression = asker && regressions.get(asker.activity_run_id)
      if (!regression?.to) return []
      const destination = latestRun(
        activityRuns,
        event.run_id,
        regression.to,
        at,
      )
      return [
        {
          block: {
            activity_run_id: `exhausted:${event.event_id}`,
            run_id: event.run_id,
            seq: null,
            name: regression.to,
            kind: destination === undefined ? 'code' : destination.kind,
            owner: destination === undefined ? 'pi-crust' : destination.owner,
            description: EXHAUSTED_RETURN_DESCRIPTION,
            status: 'fail',
            error: null,
            started_at: event.started_at,
            ended_at: null,
          },
          from,
          because: regression.because,
          budget:
            typeof attempts === 'number' &&
            Number.isFinite(attempts) &&
            Array.isArray(spent)
              ? {
                  attempts,
                  spent: spent.filter(
                    (item): item is string => typeof item === 'string',
                  ),
                }
              : undefined,
        },
      ]
    })
