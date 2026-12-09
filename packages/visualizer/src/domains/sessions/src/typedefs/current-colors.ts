import { z } from 'zod'

export const currentColorsSchema = z.object({
  activities: z.record(z.string(), z.string()),
  lanes: z.record(z.string(), z.string()),
  problem: z.string(),
})

/** What configuration currently gives, by name. A name with no colour is absent. */
export type TCurrentColors = Readonly<{
  /** Activities, Planners and terminal Activities, keyed by name. */
  activities: Readonly<Record<string, string>>
  /** Lanes, keyed by name: `engineer`, `code`. */
  lanes: Readonly<Record<string, string>>
  /** Empty when the colours were determined; otherwise why they were not. */
  problem: string
}>

export const UNREADABLE_COLORS =
  'cannot read the current colours the server reported'

export const noColors = (problem: string): TCurrentColors => ({
  activities: {},
  lanes: {},
  problem,
})

export const NO_COLORS: TCurrentColors = noColors('')

export const currentColorsFrom = (body: unknown): TCurrentColors => {
  const parsed = currentColorsSchema.safeParse(body)
  return parsed.success ? parsed.data : noColors(UNREADABLE_COLORS)
}
