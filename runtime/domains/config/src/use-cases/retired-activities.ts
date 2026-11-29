import { isTable, tableOf } from './merge-layers'
import type { TLayerDocument } from './removed-settings'

export const RETIRED_ACTIVITIES = ['document', 'ux-research'] as const

/** Explain assignment-only tables without reserving names developers may reuse. */
export const retiredActivityFaults = (
  layers: readonly TLayerDocument[],
): readonly string[] => {
  const complete = (name: string): boolean =>
    layers.some(({ document }) => {
      const raw = tableOf(document)
      return (
        Object.hasOwn(tableOf(raw.defaults), 'writes') ||
        Object.hasOwn(tableOf(tableOf(raw.activities)[name]), 'writes')
      )
    })

  return layers.flatMap(({ file, document }) =>
    RETIRED_ACTIVITIES.filter(
      (name) =>
        isTable(tableOf(tableOf(document).activities)[name]) && !complete(name),
    ).map(
      (name) =>
        `${file}: activities.${name} — pi-crust no longer ships the '${name}' Activity, so this table configures nothing it ships. Delete the table. To keep an Activity of your own under this name, give the table every field a new Activity needs, starting with \`writes\` (references/config.md, "Activities, Planners and terminal entries").`,
    ),
  )
}
