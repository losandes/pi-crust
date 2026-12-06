import { expect, test } from 'bun:test'
import {
  EMPTY_REPOSITORY_PATH,
  shippedEnv,
} from '../../../../testing/shipped-layer'
import { layersFixture } from './config-layer-fixture.test'
import { configProvenance } from './config-provenance'

test(
  [
    'given #277 SC1 shipped lane defaults',
    'when provenance is requested',
    'it should attribute amber and teal to the shipped Activity file',
  ].join(', '),
  () => {
    // given
    const env = shippedEnv({})
    // when
    const entries = configProvenance(EMPTY_REPOSITORY_PATH, env)
    // then
    for (const [name, color] of [
      ['engineer', 'amber'],
      ['code', 'teal'],
    ]) {
      const entry = entries.find((one) => one.key === `lanes.${name}.color`)
      expect(entry?.value).toBe(color)
      expect(entry?.source).toStartWith('shipped default — ')
      expect(entry?.source).toEndWith('runtime/config/crust.activities.toml')
    }
  },
)

for (const repository of [false, true]) {
  test(
    [
      `given #277 SC2 machine lane overrides and repository override=${repository}`,
      'when provenance is requested',
      'it should identify the last file stating each lane colour',
    ].join(', '),
    () => {
      // given
      using f = layersFixture({
        'package/crust.activities.toml':
          '[activities.build]\nwrites = []\n[planners.operator]\nwrites = []\n[planners.triage]\nwrites = []\n[terminal.gh-pull-request]\nwrites = []\n[lanes.engineer]\ncolor = "amber"\n[lanes.code]\ncolor = "teal"\n',
        'machine/crust.activities.toml': `[lanes.code]\ncolor = "green"\n${repository ? '[lanes.engineer]\ncolor = "rose"\n' : ''}`,
        'repository/pi-crust.toml': repository
          ? '[lanes.engineer]\ncolor = "blue"\n'
          : '',
      })
      // when
      const entries = configProvenance(f.repositoryPath, f.env)
      // then
      expect(entries.find((one) => one.key === 'lanes.code.color')).toEqual({
        key: 'lanes.code.color',
        value: 'green',
        source: `machine — ${f.root}/machine/crust.activities.toml`,
      })
      expect(entries.find((one) => one.key === 'lanes.engineer.color')).toEqual(
        {
          key: 'lanes.engineer.color',
          value: repository ? 'blue' : 'amber',
          source: repository
            ? `repository — ${f.repositoryPath}`
            : `shipped default — ${f.root}/package/crust.activities.toml`,
        },
      )
    },
  )
}

for (const mode of ['direct', 'inherited', 'empty'] as const) {
  test(
    [
      `given #277 SC4 ${mode} entry colours and no lane tables`,
      'when provenance is requested',
      'it should list all entry and lane colours with their sources in order',
    ].join(', '),
    () => {
      // given
      using f = layersFixture({
        'package/crust.activities.toml':
          '[activities.build]\nwrites = []\n[planners.operator]\nwrites = []\n[planners.triage]\nwrites = []\n[terminal.gh-pull-request]\nwrites = []\n',
        'machine/crust.config.toml':
          mode === 'inherited' ? '[defaults]\ncolor = "cyan"\n' : '',
        'machine/crust.activities.toml':
          mode === 'direct' ? '[activities.build]\ncolor = "lime"\n' : '',
        'repository/pi-crust.toml':
          '[lifecycles.quick]\nstages = [{ name = "work", serial = ["build"] }]\n',
      })
      // when
      const entries = configProvenance(f.repositoryPath, f.env)
      const keys = entries.map((one) => one.key)
      // then
      for (const key of [
        'activities.build.color',
        'planners.operator.color',
        'planners.triage.color',
        'terminal.gh-pull-request.color',
      ]) {
        expect(entries.find((one) => one.key === key)).toEqual({
          key,
          value:
            mode === 'inherited'
              ? 'cyan'
              : mode === 'direct' && key === 'activities.build.color'
                ? 'lime'
                : '',
          source:
            mode === 'inherited'
              ? `machine — ${f.root}/machine/crust.config.toml (via defaults.color)`
              : mode === 'direct' && key === 'activities.build.color'
                ? `machine — ${f.root}/machine/crust.activities.toml`
                : 'shipped default — built in (via defaults.color)',
        })
      }
      for (const name of ['engineer', 'code']) {
        const key = `lanes.${name}.color`
        expect(entries.find((one) => one.key === key)).toEqual({
          key,
          value: '',
          source: 'shipped default — built in',
        })
        expect(keys.indexOf(key)).toBeGreaterThan(
          keys.findLastIndex((one) => one.startsWith('terminal.')),
        )
        expect(keys.indexOf(key)).toBeLessThan(
          keys.findIndex((one) => one.startsWith('lifecycles.')),
        )
      }
    },
  )
}

for (const variable of ['none', 'valid', 'invalid']) {
  test(
    [
      `given @SC22 layered values and ${variable} environment overrides`,
      'when provenance is requested',
      'it should report effective values with the last stating layer and inherited source',
    ].join(', '),
    () => {
      // given
      using f = layersFixture({
        'package/crust.config.toml':
          '[defaults]\nmodel = "package-model"\nthinking = "high"\n',
        'package/crust.activities.toml':
          '[activities.build]\nwrites = []\n[planners.operator]\nwrites = []\n[planners.triage]\nwrites = []\n[terminal.gh-pull-request]\nwrites = []\n',
        'machine/crust.config.toml':
          'poll_ms = 250\n[ports]\nbackend = 4700\nfrontend = 4701\n',
        'machine/crust.activities.toml':
          '[activities.build]\nmodel = "machine-model"\n[terminal.gh-pull-request]\ndelivery = { draft = true }\n',
        'repository/pi-crust.toml':
          '[terminal.gh-pull-request]\ndelivery = { base = "develop" }\n[lifecycles.quick]\nstages = [{ name = "work", serial = ["build"] }]\n',
      })
      const env = {
        ...f.env,
        ...(variable === 'none'
          ? {}
          : {
              CRUST_DB: 'environment.db',
              CRUST_DATA_DIR: '/environment/data',
              CRUST_BE_PORT: variable === 'valid' ? '4800' : 'bad',
              CRUST_FE_PORT: variable === 'valid' ? '4801' : '0',
            }),
      }
      // when
      const actual = configProvenance(f.repositoryPath, env)
      const entry = (key: string) => actual.find((one) => one.key === key)
      // then
      expect(entry('activities.build.model')).toMatchObject({
        value: 'machine-model',
        source: `machine — ${f.root}/machine/crust.activities.toml`,
      })
      expect(entry('activities.build.thinking')?.source).toContain(
        '(via defaults.thinking)',
      )
      expect(
        entry('terminal.gh-pull-request.delivery.remote')?.value,
      ).toBeUndefined()
      expect(entry('terminal.gh-pull-request.delivery.base')?.source).toBe(
        `repository — ${f.repositoryPath}`,
      )
      expect(entry('terminal.gh-pull-request.delivery.draft')?.value).toBe(true)
      expect(entry('lifecycles.quick.stages')?.value).toEqual(['work'])
      expect(entry('defaults.color')?.source).toBe('shipped default — built in')
      expect(entry('ports.backend')?.value).toBe(
        variable === 'valid' ? 4800 : 4700,
      )
      expect(entry('ports.frontend')?.source).toContain(
        variable === 'valid' ? 'environment — CRUST_FE_PORT' : 'machine —',
      )
      expect(entry('db')).toBeUndefined()
      expect(entry('defaults.data_dir')?.source).toBe(
        variable === 'none'
          ? 'shipped default — built in'
          : 'environment — CRUST_DATA_DIR',
      )
    },
  )
}

test(
  [
    'given the shipped data location and no overrides',
    'when configuration provenance is reported',
    'it should show exactly one location from the shipped defaults',
  ].join(', '),
  () => {
    // given
    const env = shippedEnv({})
    // when
    const entries = configProvenance(EMPTY_REPOSITORY_PATH, env)
    const locations = entries.filter((entry) => entry.key.includes('data_dir'))
    // then
    expect(locations.length).toBe(1)
    expect(locations[0]?.value).toBe('~/.pi-crust/data')
    expect(locations[0]?.source).toStartWith('shipped default — ')
    expect(locations[0]?.source).toEndWith('runtime/config/crust.config.toml')
    expect(entries.some((entry) => entry.key === 'db')).toBe(false)
  },
)
