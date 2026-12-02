#!/usr/bin/env bun
/**
 * install — set pi-crust up in the cwd. Idempotent.
 *
 * Usage:
 *     crust init [--yes] [--refresh]
 *     crust update
 *
 * Writes a missing pi-crust.toml and refreshes the template-owned environment example.
 * First machine setup asks where and whether to copy examples; --yes takes defaults,
 * CRUST_SKIP_MACHINE_CONFIG declines. Existing machine configuration is untouched.
 * crust update passes --update to repeat repository setup only.
 * Obsolete runtime paths are removed.
 * --refresh is accepted for compatibility and changes nothing.
 * --force is a deprecated alias through 0.1.x; remove it in 0.2.0.
 * Legacy configuration and prompt directories are left untouched.
 */

import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { askText } from '../runtime/domains/cli'
import { skipMachineConfigFromEnv, type TEnv } from '../runtime/lib/system'
import { carryOutMachineSetup, planMachineSetup } from './machine-setup'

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
  env: TEnv
  home: string
  interactive: boolean
  ask: typeof askText
  write: (text: string) => unknown
  warn: (text: string) => unknown
}>

const LIVE_DEPS: TInstallDeps = {
  root: process.cwd(),
  templates: TEMPLATES,
  env: process.env,
  home: process.env.HOME ?? homedir(),
  interactive:
    process.stdin.isTTY === true &&
    typeof process.stdin.setRawMode === 'function',
  ask: askText,
  write: process.stdout.write.bind(process.stdout),
  warn: process.stderr.write.bind(process.stderr),
}

export const main =
  (deps: TInstallDeps) =>
  async (argv: readonly string[]): Promise<number> => {
    const update = argv.includes('--update')
    const skip = update
      ? { status: 'ok' as const, data: false }
      : skipMachineConfigFromEnv(deps.env)
    if (skip.status === 'error') {
      deps.warn(`crust init: ${skip.error.message} Nothing was changed.\n`)
      return 2
    }
    const plan = await planMachineSetup(deps)({
      yes: argv.includes('--yes'),
      update,
      skip: skip.data,
    })
    if (plan.kind === 'refused') {
      deps.warn(
        'crust init: machine-level setup has questions to ask and no terminal is attached. Run crust init --yes to take the defaults, or set CRUST_SKIP_MACHINE_CONFIG=true to skip machine-level setup. Nothing was changed.\n',
      )
      return 2
    }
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
    ])
    const example = join(root, '.env.pi-crust.example')
    const exampleSource = join(templates, 'project/env.pi-crust.example')
    const outdated =
      existsSync(example) &&
      !readFileSync(example).equals(readFileSync(exampleSource))
    const exampleTally = outdated
      ? EMPTY_TALLY
      : existsSync(example)
        ? EMPTY_TALLY
        : stamp(exampleSource, example)
    if (outdated) copyFileSync(exampleSource, example)
    const all = mergeTally([tally, exampleTally, removeOrphans(root)])

    say(`crust installed into ${root}`)
    if (deprecatedForce) {
      say(
        '  --force is deprecated; use --refresh (alias supported through 0.1.x).',
      )
    }
    say(`  stamped: ${all.stamped.length} file(s)`)
    for (const path of all.stamped) {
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
    if (outdated) {
      say('  replaced: 1 file(s) — template-owned and out of date')
      say(`    ~ ${example}`)
    }
    carryOutMachineSetup({
      source: join(templates, 'machine/config'),
      home: deps.home,
    })(plan).forEach(say)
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

if (import.meta.main) process.exit(await main(LIVE_DEPS)(process.argv.slice(2)))
