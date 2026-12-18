import { expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { configFaultSchema } from '../typedefs/config-layer'

test(
  [
    'given an invalid path policy value',
    'when loading settings',
    'it should retain the full error but give the doctor only keys',
  ].join(', '),
  () => {
    // given
    using f = layersFixture()
    writeFileSync(
      f.repositoryPath,
      '[defaults.protected]\nread = "SECRET_MARKER"\n',
    )
    // when
    const actual = safeParseSettlement(() =>
      loadConfigWithNotes(f.repositoryPath, f.env),
    )
    // then
    expect(actual.status).toBe('error')
    if (actual.status === 'error') {
      expect(actual.error.message).toContain(
        'SECRET_MARKER is not a path policy',
      )
      expect(configFaultSchema.parse(actual.error.cause)).toEqual({
        kind: 'invalid-settings',
        keys: ['defaults.protected.read'],
      })
    }
  },
)

import { join } from 'node:path'
import {
  crustConfigSchema,
  DEFAULT_CONFIG_PATH,
} from '../../../../lib/contracts'
import { assembleConfig } from './assemble-config'
import { aLayer, layersFixture } from './config-layer-fixture.test'
import {
  loadConfig,
  loadConfigWithNotes,
  resolveAgent,
  resolveConfig,
} from './load-config'

for (const machine of [false, true]) {
  test(
    [
      `given package and ${machine ? 'machine' : 'repository'} models`,
      'when loading two repositories after a machine edit',
      'it should merge on every load without modifying either repository',
    ].join(', '),
    () => {
      // given
      using f = layersFixture({
        'package/crust.config.toml':
          '[defaults]\nmodel = "package/model"\nthinking = "high"\n',
        'package/crust.activities.toml':
          '[activities.build]\nwrites = ["src/"]\nattempts = 3\npurpose = "Build"\n[planners.operator]\nwrites = []\n[planners.triage]\nwrites = []\n[terminal.gh-pull-request]\nwrites = []\n',
        'machine/crust.activities.toml':
          '[activities.build]\nmodel = "machine/model"\n',
        [`repository/${DEFAULT_CONFIG_PATH}`]: machine
          ? '# empty\n'
          : '[activities.build]\nmodel = "repository/model"\n',
      })
      const other = f.write(`other/${DEFAULT_CONFIG_PATH}`, '# empty\n')
      const before = [f.repositoryPath, other].map((path) =>
        readFileSync(path, 'utf8'),
      )
      // when
      const one = loadConfigWithNotes(f.repositoryPath, f.env)
      f.write(
        'machine/crust.activities.toml',
        '[activities.build]\nmodel = "machine/new"\n',
      )
      const two = [f.repositoryPath, other].map(
        (path) => loadConfigWithNotes(path, f.env).config,
      )
      // then
      expect(one.config.activities[0]?.model).toBe(
        machine ? 'machine/model' : 'repository/model',
      )
      expect(two.map((cfg) => cfg.activities[0]?.model)).toEqual([
        machine ? 'machine/new' : 'repository/model',
        'machine/new',
      ])
      expect(two[0]?.activities[0]).toMatchObject({
        purpose: 'Build',
        writes: ['src/'],
        attempts: 3,
        thinking: 'high',
      })
      expect(
        [f.repositoryPath, other].map((path) => readFileSync(path, 'utf8')),
      ).toEqual(before)
      expect(one.machinePath).toBe(f.env.CRUST_MACHINE_CONFIG)
    },
  )
}

test(
  [
    'given a lifecycle with a malformed stage',
    'when configuration loads',
    'it should refuse and name the lifecycle and the stage fault',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      [`repository/${DEFAULT_CONFIG_PATH}`]:
        '[lifecycles.broken]\nstages = [{ name = "bad", serial = ["build"], concurrent = ["build"] }]\n',
    })
    // when
    const actual = () => loadConfig(f.repositoryPath, f.env)
    // then
    expect(actual).toThrow('broken:')
    expect(actual).toThrow('both serial and concurrent')
  },
)

test(
  [
    'given an Activity declared only in the machine configuration',
    'when loaded',
    'it should resolve its prompts beside the machine configuration directory',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'machine/crust.activities.toml': '[activities.spike]\nwrites = []\n',
    })
    // when
    const cfg = loadConfig(f.repositoryPath, f.env)
    // then
    expect(resolveAgent(cfg, 'spike').prompts).toBe(
      join(f.root, 'prompts/spike'),
    )
  },
)

for (const [name, text, offender] of [
  [
    'an Activity that states no writes',
    '[activities.incomplete]\npurpose = "no writes"\n',
    'activities.incomplete.writes',
  ],
  [
    'a task triggered before an Activity that does not exist',
    '[tasks.check]\nwhen = [{ before = "missing" }]\nrun = "true"\n',
    "task 'check'",
  ],
  ['a top-level key no file accepts', 'unknown = 1\n', "key 'unknown'"],
  [
    'a lane that does not exist',
    '[lanes.reviewer]\ncolor = "red"\n',
    'reviewer',
  ],
] as const) {
  test(
    [
      `given ${name} in the repository settings`,
      'when loading',
      'it should refuse and name the offending setting',
    ].join(', '),
    () => {
      // given
      using f = layersFixture({ [`repository/${DEFAULT_CONFIG_PATH}`]: text })
      // when
      const actual = () => loadConfig(f.repositoryPath, f.env)
      // then
      expect(actual).toThrow(offender)
    },
  )
}

test(
  [
    'given defaults and explicit entry values',
    'when resolving an assembled configuration',
    'it should inherit only absent fields and refuse an unknown agent',
  ].join(', '),
  () => {
    // given
    const assembled = assembleConfig([
      aLayer('repository', {
        defaults: {
          model: 'inherited',
          thinking: 'high',
          tools: ['read'],
          writes: ['src/'],
        },
        activities: {
          plan: {},
          scout: { tools: [], writes: [], thinking: 'low' },
        },
        planners: { operator: {}, triage: {} },
        terminal: { 'gh-pull-request': {} },
      }),
    ])
    // when
    const cfg = resolveConfig(assembled.document)
    // then
    expect(resolveAgent(cfg, 'plan')).toMatchObject({
      model: 'inherited',
      thinking: 'high',
      tools: ['read'],
      writes: ['src/'],
    })
    expect(resolveAgent(cfg, 'scout')).toMatchObject({
      tools: [],
      writes: [],
      thinking: 'low',
    })
    expect(() => resolveAgent(cfg, 'missing')).toThrow('available: plan, scout')
  },
)

test(
  [
    'given no Planners or terminal entries and no ordinary Activities',
    'when resolving the configuration',
    'it should still report the required engine entries',
  ].join(', '),
  () => {
    // given
    const document = crustConfigSchema.parse({})
    // when
    const actual = () => resolveConfig(document)
    // then
    expect(actual).toThrow("planner 'operator'")
    expect(actual).toThrow("terminal Activity 'gh-pull-request'")
  },
)

test(
  [
    'given a legacy configuration beside a valid repository file',
    'when loading with a notifier',
    'it should announce the unread file without applying its settings',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'repository/.pi-crust/config/crust.config.yaml':
        'defaults: { model: ignored }',
    })
    const notices: string[] = []
    // when
    const cfg = loadConfig(f.repositoryPath, f.env, (notice) => {
      // biome-ignore lint/plugin/no-array-mutation: recording the injected notification boundary is this test's assertion input
      notices.push(notice)
    })
    // then
    expect(cfg.defaults.model).not.toBe('ignored')
    expect(notices[0]).toContain('not read')
  },
)

test(
  [
    'given a removed setting in the package, machine and repository files',
    'when loading',
    'it should refuse and name the setting in every file that states it',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'package/crust.config.toml': 'db = "old.db"',
      'machine/crust.config.toml': 'db = "old.db"',
      [`repository/${DEFAULT_CONFIG_PATH}`]: 'db = "old.db"',
    })
    // when
    const actual = safeParseSettlement(() =>
      loadConfigWithNotes(f.repositoryPath, f.env),
    )
    // then
    expect(actual.status).toBe('error')
    if (actual.status === 'error') {
      const settings = actual.error.message
        .split('\n')
        .filter((line) => line.includes(': db — '))
        .map((line) => line.slice(line.indexOf(f.root)).split(': db — ')[0])
      expect(settings).toEqual([
        join(f.root, 'package/crust.config.toml'),
        join(f.root, 'machine/crust.config.toml'),
        f.repositoryPath,
      ])
    }
  },
)

test(
  [
    'given a themes table in the repository settings',
    'when loading',
    'it should load without the table and warn that it is ignored',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      [`repository/${DEFAULT_CONFIG_PATH}`]: '[themes.x]\nstylesheet = "x.css"',
    })
    // when
    const loaded = loadConfigWithNotes(f.repositoryPath, f.env)
    // then
    expect(loaded.warnings).toHaveLength(1)
    expect(Object.keys(loaded.config)).not.toContain('themes')
  },
)
test(
  [
    'given malformed machine themes',
    'when runtime configuration loads',
    'it should not validate viewer registrations',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({ 'machine/crust.config.toml': 'themes = 42' })
    // when
    const loaded = loadConfigWithNotes(f.repositoryPath, f.env)
    // then
    expect(loaded.warnings).toEqual([])
  },
)

test(
  [
    'given a default colour and no lane tables',
    'when loading',
    'it should leave both lane colours empty rather than inherit the default',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'machine/crust.config.toml': '[defaults]\ncolor = "cyan"\n',
    })
    // when
    const actual = loadConfigWithNotes(f.repositoryPath, f.env).config
    // then
    expect(actual.lanes).toEqual({
      engineer: { color: '' },
      code: { color: '' },
    })
  },
)

test(
  [
    'given lanes stated in a machine file that does not accept them',
    'when loading',
    'it should refuse and name the file that does',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'machine/crust.config.toml': '[lanes.code]\ncolor = "red"\n',
    })
    // when
    const actual = () => loadConfigWithNotes(f.repositoryPath, f.env)
    // then
    expect(actual).toThrow("key 'lanes'")
    expect(actual).toThrow('crust.activities.toml')
  },
)
