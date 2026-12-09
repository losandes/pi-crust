import { expect, test } from 'bun:test'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import {
  currentColors,
  type TColorPorts,
  type TCurrentColors,
} from './colors.ts'
import { PROGRAM_EXTENSION } from './writes.ts'

const withFixture = async (
  check: (
    fixture: Readonly<{
      root: string
      machine: string
      ports: TColorPorts
      repository: (name: string, config: string) => string
      direct: (
        cwd: string,
      ) => readonly Readonly<{ key: string; value?: unknown }>[]
    }>,
  ) => Promise<void>,
): Promise<void> => {
  const root = mkdtempSync(join(tmpdir(), 'crust-colors-'))
  const home = join(root, 'home')
  const machine = join(home, 'machine')
  mkdirSync(machine, { recursive: true })
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('CRUST_')),
    ),
    HOME: home,
    CRUST_MACHINE_CONFIG: machine,
  }
  const repository = (name: string, config: string): string => {
    const cwd = join(root, name)
    mkdirSync(cwd)
    const initialized = spawnSync('git', ['init', '--quiet', cwd], { env })
    expect(initialized.status).toBe(0)
    writeFileSync(join(cwd, 'pi-crust.toml'), config)
    return cwd
  }
  const direct = (
    cwd: string,
  ): readonly Readonly<{ key: string; value?: unknown }>[] => {
    const listing = spawnSync(
      process.execPath,
      [
        resolve('packages/crust/src', `cli${PROGRAM_EXTENSION}`),
        'config',
        '--json',
      ],
      { cwd, env, encoding: 'utf8' },
    )
    expect({ status: listing.status, stderr: listing.stderr }).toEqual({
      status: 0,
      stderr: '',
    })
    return JSON.parse(listing.stdout)
  }
  try {
    await check({
      root,
      machine,
      ports: { env, spawnChild: spawn },
      repository,
      direct,
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const compareListing = (
  answer: TCurrentColors,
  listing: readonly Readonly<{ key: string; value?: unknown }>[],
): void => {
  for (const { key, value } of listing) {
    const match = /^(activities|planners|terminal|lanes)\.(.+)\.color$/.exec(
      key,
    )
    if (!match || typeof value !== 'string' || value.trim() === '') continue
    const name = match[2] ?? ''
    expect(
      (match[1] === 'lanes' ? answer.lanes : answer.activities)[name],
    ).toBe(value)
  }
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given repository and machine colour overrides',
    'when the real listing is requested',
    'it should report every configured colour from all four sections',
  ].join(', '),
  async () => {
    // given
    await withFixture(async ({ machine, ports, repository, direct }) => {
      writeFileSync(
        join(machine, 'crust.activities.toml'),
        '[lanes.engineer]\ncolor = "amber"\n[lanes.code]\ncolor = "teal"\n',
      )
      const cwd = repository('repo', '[activities.build]\ncolor = "lime"\n')
      // when
      const answer = await currentColors(ports)({ cwd, findRepository: true })
      // then
      expect(answer.problem).toBe('')
      expect(answer.activities.build).toBe('lime')
      expect(answer.lanes).toEqual({ engineer: 'amber', code: 'teal' })
      compareListing(answer, direct(cwd))
    })
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given two repositories sharing machine settings',
    'when each repository is asked for colours',
    'it should preserve their different build overrides',
  ].join(', '),
  async () => {
    // given
    await withFixture(async ({ ports, repository }) => {
      const first = repository('first', '[activities.build]\ncolor = "lime"\n')
      const second = repository(
        'second',
        '[activities.build]\ncolor = "rose"\n',
      )
      // when
      const lime = await currentColors(ports)({
        cwd: first,
        findRepository: true,
      })
      const rose = await currentColors(ports)({
        cwd: second,
        findRepository: true,
      })
      // then
      expect(lime.activities.build).toBe('lime')
      expect(rose.activities.build).toBe('rose')
      expect([lime.problem, rose.problem]).toEqual(['', ''])
    })
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a machine build colour',
    'when it changes between requests',
    'it should report the new colour without restarting',
  ].join(', '),
  async () => {
    // given
    await withFixture(async ({ root, machine, ports }) => {
      const file = join(machine, 'crust.activities.toml')
      writeFileSync(file, '[activities.build]\ncolor = "pink"\n')
      const before = await currentColors(ports)({
        cwd: root,
        findRepository: true,
      })
      // when
      writeFileSync(file, '[activities.build]\ncolor = "lime"\n')
      const after = await currentColors(ports)({
        cwd: root,
        findRepository: true,
      })
      // then
      expect(before.activities.build).toBe('pink')
      expect(after.activities.build).toBe('lime')
      expect([before.problem, after.problem]).toEqual(['', ''])
    })
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a store inside a repository with colour overrides',
    'when repository discovery is disabled',
    'it should report machine and shipped colours only',
  ].join(', '),
  async () => {
    // given
    await withFixture(async ({ root, machine, ports, repository, direct }) => {
      writeFileSync(
        join(machine, 'crust.activities.toml'),
        '[lanes.code]\ncolor = "green"\n',
      )
      const cwd = repository(
        'repo',
        '[activities.build]\ncolor = "lime"\n[lanes.engineer]\ncolor = "rose"\n',
      )
      const reference = direct(root)
      // when
      const enabled = await currentColors(ports)({ cwd, findRepository: true })
      const disabled = await currentColors(ports)({
        cwd,
        findRepository: false,
      })
      // then
      expect(enabled.activities.build).toBe('lime')
      expect(disabled.problem).toBe('')
      expect(disabled.lanes.code).toBe('green')
      expect(disabled.activities.build).not.toBe('lime')
      expect(disabled.lanes.engineer).not.toBe('rose')
      expect(
        reference.find(({ key }) => key === 'activities.build.color')?.value,
      ).toBe(disabled.activities.build)
      expect(
        reference.find(({ key }) => key === 'lanes.engineer.color')?.value,
      ).toBe(disabled.lanes.engineer)
      compareListing(disabled, reference)
    })
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an unknown reviewer lane in machine configuration',
    'when the real listing rejects it',
    'it should return empty maps and the configuration diagnostic',
  ].join(', '),
  async () => {
    // given
    await withFixture(async ({ root, machine, ports }) => {
      writeFileSync(
        join(machine, 'crust.activities.toml'),
        '[lanes.reviewer]\ncolor = "pink"\n',
      )
      // when
      const answer = await currentColors(ports)({
        cwd: root,
        findRepository: true,
      })
      // then
      expect(answer.activities).toEqual({})
      expect(answer.lanes).toEqual({})
      expect(answer.problem).toContain('reviewer')
    })
  },
)
