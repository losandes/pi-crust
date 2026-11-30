import { z } from 'zod'
import type { EventRow } from '@/domains/events'
import { parsePayload } from '@/domains/events'
import type { ActivityRun } from '../typedefs/activity-run'

export const REGRESSION_EVENT = 'regression'
export const REGRESSION_GLYPH = '\u21b6'

export type TRegression = Readonly<{ to: string; because: string }>
export type TRegressions = ReadonlyMap<string, TRegression>

const destinationSchema = z.object({
  to: z.string().min(1),
  because: z.unknown().optional(),
})

export const deriveRegressions = (events: readonly EventRow[]): TRegressions =>
  new Map(
    events
      .toSorted((a, b) => a.rowid - b.rowid)
      .flatMap((event) => {
        if (
          event.type !== 'log' ||
          event.name !== REGRESSION_EVENT ||
          typeof event.activity_run_id !== 'string' ||
          event.activity_run_id.length === 0
        )
          return []
        const parsed = destinationSchema.safeParse(
          parsePayload(event.payload_json),
        )
        if (!parsed.success) return []
        return [
          [
            event.activity_run_id,
            {
              to: parsed.data.to,
              because:
                typeof parsed.data.because === 'string'
                  ? parsed.data.because
                  : '',
            },
          ] as const,
        ]
      }),
  )

export const regressionFor = (
  regressions: TRegressions,
  activityRun: Readonly<Pick<ActivityRun, 'activity_run_id' | 'status'>>,
): TRegression | undefined =>
  activityRun.status === 'success'
    ? regressions.get(activityRun.activity_run_id)
    : undefined

export const regressionTitle = (
  name: string,
  regression: TRegression,
): string => `${name} — sent the run back to ${regression.to}`
