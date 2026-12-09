import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { Envelope, RegressionMark } from './types.ts'

export type TRegression = Readonly<
  RegressionMark & {
    blocking: readonly string[]
    because: string
  }
>
export type TRegressions = ReadonlyMap<string, TRegression>

const reportSchema = z.object({
  approved: z.unknown().optional(),
  blocking: z.unknown().optional(),
  regress_to: z.unknown().optional(),
})
const returnSchema = z.object({
  activity: z.unknown().optional(),
  because: z.unknown().optional(),
})

const decidingReports = (
  envelopes: readonly Envelope[],
): ReadonlyMap<string, Envelope> =>
  new Map(
    envelopes.flatMap((envelope) =>
      envelope.valid === 1 && envelope.activity_run_id
        ? [[envelope.activity_run_id, envelope] as const]
        : [],
    ),
  )

export const deriveRegressions = (
  envelopes: readonly Envelope[],
): TRegressions =>
  new Map(
    [...decidingReports(envelopes)].flatMap(([id, envelope]) => {
      const json = safeParseSettlement((): unknown =>
        JSON.parse(envelope.payload_json ?? 'null'),
      )
      if (json.status === 'error') return []
      const report = reportSchema.safeParse(json.data)
      if (!report.success) return []
      const rejected =
        envelope.output_type === 'ReviewOutput' && report.data.approved !== true
      const destination = returnSchema.safeParse(report.data.regress_to)
      const to =
        destination.success && typeof destination.data.activity === 'string'
          ? destination.data.activity
          : ''
      const because =
        to &&
        destination.success &&
        typeof destination.data.because === 'string'
          ? destination.data.because
          : ''
      const blocking =
        rejected && Array.isArray(report.data.blocking)
          ? report.data.blocking.filter(
              (item): item is string => typeof item === 'string',
            )
          : []
      return rejected || to
        ? [[id, { rejected, to, because, blocking }] as const]
        : []
    }),
  )

export const reviewRunIds = (
  envelopes: readonly Envelope[],
): ReadonlySet<string> =>
  new Set(
    [...decidingReports(envelopes)].flatMap(([id, envelope]) =>
      envelope.output_type === 'ReviewOutput' ? [id] : [],
    ),
  )
