import { z } from 'zod'
import type { TWriteResult } from '@/lib/api-client'

export const ABORT_STOPPED_TEXT =
  'the run is stopped — pick it up again when you are ready'
const verdictSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('stopped') }),
  z.object({ outcome: z.literal('not_effective'), reason: z.string() }),
])
export const abortOutcome = (result: TWriteResult): TWriteResult => {
  if (!result.ok) return result
  const parsed = verdictSchema.safeParse(result.data)
  if (parsed.success && parsed.data.outcome === 'stopped') return result
  const reason =
    parsed.success && parsed.data.outcome === 'not_effective'
      ? parsed.data.reason
      : 'the server did not say what happened'
  return { ok: false, problem: `the abort did not take effect: ${reason}` }
}
