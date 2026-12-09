/**
 * pi-crust List — what this repository offers, read from its configuration.
 *
 * `crust default` used to answer this, because there was a recipe per
 * Activity and per Lifecycle. That list was a second copy of the registry,
 * written by hand in a file configuration cannot reach, and it drifted in the
 * direction nobody notices: four Lifecycles were added and the recipes went
 * on offering three.
 *
 * So the recipes stopped naming them and this reads the registry instead.
 * A new Activity table in any TOML layer appears here without a second registry.
 * Four shipped Lifecycles have a command again: gh-issue, ship, ship-plan and
 * ship-outcome. Each definition names only its Lifecycle; run resolves the
 * Stages from configuration rather than keeping a second Stage list.
 */

import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { unknownActivityNames } from '../../domains/activities/index'
import { loadConfig } from '../../domains/config/index'
import { loadLifecycles } from '../../domains/planning/index'
import { RUN_RECIPE } from '../../domains/runs/src/use-cases/command-line'
import type { TPiCrustConfig, TStage } from '../../lib/contracts'
import type { TEnv } from '../../lib/system/index'
import { paint } from '../../lib/terminal/index'
import { PLANNERS } from './menu-options'

export type TEntry = Readonly<{ name: string; detail: string }>

export type TCatalogue = Readonly<{
  lifecycles: readonly TEntry[]
  planners: readonly TEntry[]
  activities: readonly TEntry[]
  terminal: readonly TEntry[]
}>

/**
 * The catalogue, in the order each file declares.
 *
 * Hidden Activities are listed and marked rather than dropped. Hiding is a
 * preference about a menu; a list whose purpose is "what can I name" would be
 * lying if it left out something `--activities` still runs.
 */
export const renderCatalogue = (catalogue: TCatalogue): string => {
  const width = Math.max(
    ...[
      ...catalogue.lifecycles,
      ...catalogue.planners,
      ...catalogue.activities,
      ...catalogue.terminal,
    ].map((entry) => entry.name.length),
    4,
  )
  const section = (
    title: string,
    how: string,
    entries: readonly TEntry[],
  ): readonly string[] => [
    '',
    paint(title, 'bold'),
    paint(`  ${how}`, 'dim'),
    ...(entries.length === 0
      ? [paint('  (none)', 'dim')]
      : entries.map(
          (entry) =>
            `  ${entry.name.padEnd(width)}  ${paint(entry.detail, 'dim')}`,
        )),
  ]

  return [
    ...section(
      'lifecycles',
      `crust ${RUN_RECIPE} "<prompt>" --lifecycle <name>`,
      catalogue.lifecycles,
    ),
    ...section(
      'planners',
      'crust <name> "<prompt>"  — they choose the chain',
      catalogue.planners,
    ),
    ...section(
      'activities',
      `crust ${RUN_RECIPE} "<prompt>" --activities a,b,c   (a+b runs at once)`,
      catalogue.activities,
    ),
    ...section(
      'terminal',
      'named last in a Lifecycle; the engine runs it once the run has settled',
      catalogue.terminal,
    ),
    '',
  ].join('\n')
}

export type TCatalogueDocument = Readonly<{
  schema_version: 1
  lifecycles: readonly Readonly<{
    name: string
    description: string
    stages: readonly Readonly<{
      name: string
      strategy: TStage['strategy']
      activities: readonly string[]
    }>[]
  }>[]
  planners: readonly Readonly<{ name: string; description: string }>[]
  activities: readonly Readonly<{
    name: string
    description: string
    hidden: boolean
  }>[]
  terminal: readonly Readonly<{ name: string; description: string }>[]
}>

export const catalogueDocument = (cfg: TPiCrustConfig): TCatalogueDocument => {
  return {
    schema_version: 1,
    lifecycles: loadLifecycles(cfg).map((lifecycle) => ({
      name: lifecycle.name,
      description: lifecycle.description,
      stages: lifecycle.stages.map(({ name, strategy, activities }) => ({
        name,
        strategy,
        activities,
      })),
    })),
    /*
     * Every Planner, not only the ones the interactive menu offers. `triage`
     * has a recipe and chooses a chain; a list of what this repository can
     * run that left it out would be answering a different question.
     */
    planners: cfg.planners.map(({ name }) => ({
      name,
      description:
        PLANNERS.find((planner) => planner.name === name)?.summary ??
        'it recommends a chain and stops, rather than running one',
    })),
    activities: cfg.activities.map((activity) => ({
      name: activity.name,
      description: activity.purpose,
      hidden: activity.hidden,
    })),
    terminal: cfg.terminal.map((entry) => ({
      name: entry.name,
      description: entry.purpose,
    })),
  }
}

export const checkedCatalogueDocument = (
  cfg: TPiCrustConfig,
): TSettlement<TCatalogueDocument> => {
  const document = safeParseSettlement(() => catalogueDocument(cfg))
  if (document.status === 'error') return document
  const faults = document.data.lifecycles.flatMap((lifecycle) =>
    lifecycle.stages.flatMap((stage) => {
      const unknown = unknownActivityNames(cfg.activities, stage.activities)
      return unknown.length === 0
        ? []
        : [
            `  ${lifecycle.name}: stage '${stage.name}' names unknown activity(s): ${unknown.join(', ')}`,
          ]
    }),
  )
  return faults.length > 0
    ? {
        status: 'error',
        error: new Error(
          `lifecycle configuration cannot run:\n${faults.join('\n')}`,
        ),
      }
    : document
}

export const describeCatalogue = (document: TCatalogueDocument): TCatalogue => {
  const describe = ({
    name,
    description,
  }: Readonly<{ name: string; description: string }>): TEntry => ({
    name,
    detail: description,
  })
  return {
    lifecycles: document.lifecycles.map(describe),
    planners: document.planners.map(describe),
    activities: document.activities.map((activity) => ({
      name: activity.name,
      detail: activity.hidden
        ? `${activity.description} (hidden from menus)`
        : activity.description,
    })),
    terminal: document.terminal.map(describe),
  }
}

export const catalogueOf = (
  configPath: string,
  env: TEnv = process.env,
): TCatalogue =>
  describeCatalogue(catalogueDocument(loadConfig(configPath, env)))
