import { fail, succeed, type TSettlement } from '@polyn/pi-crust-core/typedefs'
import type { TPiCrustConfig, TUnit } from '../../../../lib/contracts'
import { resolveAgent } from '../../../config'

export const forkTarget = (
  given: Readonly<{
    units: readonly TUnit[]
    carried: readonly string[]
    cfg: TPiCrustConfig
  }>,
): TSettlement<string, Error> => {
  const unit = given.units.find((item) =>
    item.activities.some(
      (activity) => !given.carried.includes(activity.instance),
    ),
  )
  const activity = unit?.activities.find(
    (item) => !given.carried.includes(item.instance),
  )
  if (unit === undefined || activity === undefined)
    return fail(
      new Error(
        'no Activity of this run executes before delivery — nothing can branch from the conversation',
      ),
    )
  if (unit.strategy === 'concurrent')
    return fail(
      new Error(
        `Stage '${unit.stage}' runs ${unit.activities.map((activity) => activity.instance).join(', ')} concurrently — a conversation can branch into only one Activity`,
      ),
    )
  if (activity.params.kind !== 'agent')
    return fail(
      new Error(
        `Activity '${activity.instance}' is a ${activity.params.kind} Activity — only an agent can branch from a conversation`,
      ),
    )
  const agent = resolveAgent(given.cfg, activity.params.owner)
  return agent.coding_agent === 'pi'
    ? succeed(activity.params.owner)
    : fail(
        new Error(
          `Activity '${activity.instance}' runs on ${agent.coding_agent} — only a pi agent can branch from a pi conversation`,
        ),
      )
}
