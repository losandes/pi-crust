import { z } from 'zod'

export const LANE_NAMES = ['engineer', 'code'] as const
export type TLaneName = (typeof LANE_NAMES)[number]

export const laneConfigSchema = z.strictObject({
  color: z.string().default(''),
})
export const lanesConfigSchema = z.object({
  engineer: laneConfigSchema.prefault({}),
  code: laneConfigSchema.prefault({}),
})
export type TLanesConfig = Readonly<z.infer<typeof lanesConfigSchema>>

export const laneFaults = (names: readonly string[]): readonly string[] =>
  names
    .filter((name) => !(LANE_NAMES as readonly string[]).includes(name))
    .map(
      (name) =>
        `'${name}' is under [lanes.${name}] and is not a lane — the lanes are ${LANE_NAMES.join(', ')}, and configuration cannot add one.`,
    )
