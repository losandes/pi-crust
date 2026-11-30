#!/usr/bin/env bun
/**
 * install — set pi-crust up in the cwd. Idempotent.
 *
 * Usage:
 *     crust init [--refresh]
 *     crust update
 *
 * Writes a missing pi-crust.toml and places inert machine examples only when
 * the machine configuration directory is absent, byte for byte from templates.
 * Existing repository files are left untouched; obsolete runtime paths are removed.
 * --refresh is accepted for compatibility and changes nothing.
 * --force is a deprecated alias through 0.1.x; remove it in 0.2.0.
 * Legacy configuration and prompt directories are left untouched.
 */

import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { machineConfigDir } from '../runtime/lib/system'
import { placeMachineExamples, placementReport } from './machine-examples'

const TEMPLATES = resolve(
  dirname(new URL(import.meta.url).pathname),
  '..',
  'templates',
)

/**
 * Paths the stamp used to own, removed when an install finds them.
 *
 * Earlier versions stamped the whole runtime into `.pi-crust/`. Those copies
 * are now dead weight that no code reads, and leaving them means somebody
 * edits one and wonders why nothing changed.
 *
 * The list is explicit rather than "anything not in the template". A team's
 * own file must never be a deletion candidate, and a rule phrased as an
 * exclusion makes every new file one until somebody remembers to exempt it.
 */
const ORPHANED = [
  'modules',
  'stages',
  'lifecycles',
  'harness-engineering',
  'crust.just',
  'package.json',
  'tsconfig.json',
  'bun.lock',
  'node_modules',
  'README.md',
  'consult.ts',
  'decide.ts',
  'please.ts',
  'prune.ts',
  'report.ts',
  'steer.ts',
  'workspaces.ts',
]

const removeOrphans = (root: string): TTally => {
  const gone = ORPHANED.filter((name) => {
    const path = join(root, '.pi-crust', name)
    if (!existsSync(path)) {
      return false
    }
    rmSync(path, { recursive: true, force: true })

    return true
  })
  return gone.length > 0
    ? tallyOf(
        'stamped',
        `removed ${gone.length} path(s) the runtime no longer owns`,
      )
    : EMPTY_TALLY
}

type TTally = Readonly<{
  stamped: readonly string[]
  skipped: readonly string[]
}>

const EMPTY_TALLY: TTally = {
  stamped: [],
  skipped: [],
}

/** One entry, as a `TTally` ready to merge \u2014 the unit every helper below returns. */
const tallyOf = (kind: keyof TTally, entry: string): TTally => ({
  ...EMPTY_TALLY,
  [kind]: [entry],
})

/** Combine tallies in the order they happened, which is the order they are reported in. */
const mergeTally = (tallies: readonly TTally[]): TTally =>
  tallies.reduce(
    (merged, next) => ({
      stamped: [...merged.stamped, ...next.stamped],
      skipped: [...merged.skipped, ...next.skipped],
    }),
    EMPTY_TALLY,
  )

const stamp = (source: string, destination: string): TTally => {
  if (existsSync(destination)) return tallyOf('skipped', destination)
  copyFileSync(source, destination)
  return tallyOf('stamped', destination)
}

export type TInstallDeps = Readonly<{
  /** The directory being set up. */
  root: string
  /** The package templates directory, holding project/ and machine/config/. */
  templates: string
  /** Required so tests cannot accidentally place examples in the real home. */
  machineConfig: string
  write: (text: string) => unknown
}>

const LIVE_DEPS: TInstallDeps = {
  root: process.cwd(),
  templates: TEMPLATES,
  machineConfig: machineConfigDir(process.env),
  write: process.stdout.write.bind(process.stdout),
}

export const main =
  (deps: TInstallDeps) =>
  (argv: readonly string[]): number => {
    const say = (line: string): void => {
      deps.write(`${line}\n`)
    }
    const deprecatedForce = argv.includes('--force')
    const { root, templates } = deps
    const tally = mergeTally([
      stamp(
        join(templates, 'project/pi-crust.toml'),
        join(root, 'pi-crust.toml'),
      ),
      removeOrphans(root),
    ])

    say(`crust installed into ${root}`)
    if (deprecatedForce) {
      say(
        '  --force is deprecated; use --refresh (alias supported through 0.1.x).',
      )
    }
    say(`  stamped: ${tally.stamped.length} file(s)`)
    for (const path of tally.stamped) {
      say(`    + ${path}`)
    }
    if (tally.skipped.length > 0) {
      say(
        `  left in place: ${tally.skipped.length} file(s) — setup never replaces an existing pi-crust.toml`,
      )
      for (const path of tally.skipped) {
        say(`    = ${path}`)
      }
    }
    const source = join(templates, 'machine/config')
    placementReport(
      source,
      deps.machineConfig,
    )(placeMachineExamples(source)(deps.machineConfig)).forEach(say)
    for (const name of ['config', 'prompts']) {
      const path = join(root, '.pi-crust', name)
      if (existsSync(path))
        say(
          `  ${path}: no longer read, left untouched. Migrate by hand; see <pi-crust>/references/config.md.`,
        )
    }
    const legacyPointer = join(root, '.pi-crust', 'data', 'pi-crust-home')
    if (existsSync(legacyPointer))
      say(`  ${legacyPointer}: no longer read, left untouched.`)
    const earlierExample = join(root, '.env.pi-crust.example')
    if (existsSync(earlierExample))
      say(
        `  ${earlierExample}: no longer written or refreshed by pi-crust; safe to delete.`,
      )
    say('\nnext steps:')
    say(
      '  1. set the key(s) your models need, in the invoking environment or in .env or .env.local at the repository root',
    )
    say('  2. crust demo          # two cheap read-only runs, end to end')
    say('  3. crust sessions      # what just happened')
    say('  4. crust observe       # the trace UI, needs bun')
    say(
      '\n  read <pi-crust>/references/config.md for the environment variables and the three TOML configuration layers.',
    )
    return 0
  }

if (import.meta.main) process.exit(main(LIVE_DEPS)(process.argv.slice(2)))
