import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { SKIP_INTEGRATION } from '../testing/integration'
import { runDefinition } from '../testing/run-command'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../testing/terminal-capture'
import { defineArgs } from './_args/arg-specs'
import { parseArgs } from './_args/parse-args'
import { renderEntry, renderUsage } from './_args/render-usage'
import { COMMANDS } from './index'

const expected = [
  'help',
  'default',
  'init',
  'demo',
  'list',
  'config',
  'please',
  'run',
  'gh-issue',
  'ship',
  'ship-plan',
  'ship-outcome',
  'operator',
  'triage',
  'verify',
  'resume',
  'message',
  'ask',
  'amend',
  'join',
  'report',
  'report-json',
  'sessions',
  'activity-runs',
  'tail',
  'procs',
  'observe',
  'prune',
  'update',
  '--version',
]
test(
  [
    'given the command registry',
    'when enumerated',
    'it should retain command order and register every command folder',
  ].join(', '),
  () => {
    // given
    const folders = readdirSync(import.meta.dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
      .map((entry) => entry.name)
      .toSorted()
    // when
    const actual = COMMANDS.map((command) => command.name)
    // then
    expect(actual).toEqual(expected)
    expect(
      actual
        .map((name) => (name === '--version' ? 'version' : name))
        .toSorted(),
    ).toEqual(folders)
  },
)
const value = (name: string, command: string) =>
  name === 'decision'
    ? 'approve'
    : name === 'kind'
      ? 'steer'
      : name === 'commit'
        ? 'false'
        : name === 'lifecycle'
          ? command === 'run'
            ? 'ship'
            : command
          : name === 'models'
            ? 'work=test/model'
            : name === 'age'
              ? '14d'
              : name === 'status'
                ? 'stopped'
                : 'value'
for (const command of COMMANDS) {
  const required = Object.entries(command.args.spec).flatMap(([name, arg]) =>
    arg.kind === 'positional' && !arg.schema.safeParse(undefined).success
      ? [value(name, command.name)]
      : [],
  )
  for (const [name, arg] of Object.entries(command.args.spec)) {
    if (arg.kind !== 'positional' && arg.hidden) {
      test(
        [
          `given ${command.name} hidden argument ${name}`,
          'when help is generated',
          'it should omit the internal argument',
        ].join(', '),
        () => {
          // given
          const entry = renderEntry(command).join('\n')
          // when
          // then
          expect(entry).not.toContain(arg.usage)
        },
      )
      continue
    }
    test(
      [
        `given ${command.name} argument ${name}`,
        'when its help and tokens are generated',
        'it should document and accept the declared argument',
      ].join(', '),
      () => {
        // given
        const argv =
          arg.kind === 'positional'
            ? required
            : [
                ...required,
                arg.flag,
                ...(arg.kind === 'switch' ? [] : [value(name, command.name)]),
              ]
        // when
        const parsed = parseArgs(defineArgs(command.args.spec))(argv)
        const entry = renderEntry(command).join('\n')
        // then
        expect(entry).toContain(arg.usage)
        if (arg.kind !== 'positional') expect(entry).toContain(arg.flag)
        expect(parsed.status).toBe('ok')
      },
    )
  }
  test(
    [
      `given ${command.name}`,
      'when an unknown flag is parsed',
      'it should refuse that flag by name',
    ].join(', '),
    () => {
      // given — the table or definition supplies the input
      // when
      const parsed = parseArgs(defineArgs(command.args.spec))([
        '--zz-not-a-flag',
      ])
      // then
      expect(parsed.status === 'error' && parsed.error.messages[0]).toContain(
        '--zz-not-a-flag',
      )
    },
  )
  test(
    [
      `given help for ${command.name}`,
      'when run through the same registry',
      'it should render the command usage successfully',
    ].join(', '),
    async () => {
      // given
      const help = COMMANDS.find((command) => command.name === 'help')
      if (!help) throw new Error('missing help')
      silenceTerminal()
      try {
        // when
        const actual = await runDefinition(help, { commands: COMMANDS })([
          command.name,
        ])
        // then
        expect(actual.code).toBe(0)
        expect(terminalOutput()).toContain(
          renderUsage(command).replace('usage: ', ''),
        )
      } finally {
        restoreTerminal()
      }
    },
  )
}
test.skipIf(SKIP_INTEGRATION)(
  [
    'given a fresh process',
    'when importing the registry',
    'it should finish silently without running a command',
  ].join(', '),
  () => {
    // given — the table or definition supplies the input
    // when
    const actual = spawnSync(
      'bun',
      ['-e', "import './runtime/commands/index.ts'"],
      { cwd: process.cwd(), encoding: 'utf8' },
    )
    // then
    expect(actual.status).toBe(0)
    expect(actual.stdout).toBe('')
    expect(actual.stderr).toBe('')
  },
)

import { shippedConfig } from '../testing/shipped-layer'

const shippedActivities = (): readonly string[] =>
  shippedConfig().activities.map((one) => one.name)
const shippedLifecycles = (): readonly string[] =>
  shippedConfig().lifecycles.map((one) => one.name)

const recipeNames = (): readonly string[] => COMMANDS.map((doc) => doc.name)

test(
  [
    'given use-cases/recipes',
    'when the recipes are read',
    'it should reserve Activity names for pinned lifecycle commands',
  ].join(', '),
  () => {
    // given
    const given = COMMANDS.filter((doc) => doc.lifecycle === undefined)

    // when
    const actual = given.filter((doc) => shippedActivities().includes(doc.name))

    // then
    expect(given.length).toBeGreaterThan(0)
    expect(actual).toEqual([])
  },
)

test(
  [
    'given use-cases/recipes',
    'when the recipes are read',
    'it should pin exactly the named shipped lifecycles and reserve every other name',
  ].join(', '),
  () => {
    // given
    const given = COMMANDS

    // when
    const pinned = given.filter((doc) => doc.lifecycle !== undefined)
    const unpinned = given.filter((doc) => doc.lifecycle === undefined)

    // then
    expect(
      unpinned.filter((doc) => shippedLifecycles().includes(doc.name)),
    ).toEqual([])
    expect(pinned.map((doc) => doc.name).toSorted()).toEqual([
      'gh-issue',
      'ship',
      'ship-outcome',
      'ship-plan',
    ])
    for (const doc of pinned) {
      expect(doc.lifecycle).toBe(doc.name)
      expect(shippedLifecycles()).toContain(doc.name)
    }
  },
)

test(
  [
    'given use-cases/recipes',
    'when a developer asks what this repository can run',
    'it should be a recipe, because the recipe list no longer answers it',
  ].join(', '),
  () => {
    // given
    const given = recipeNames()

    // when
    const actual = ['list', 'run'].filter((name) => !given.includes(name))

    // then
    expect(actual).toEqual([])
  },
)
