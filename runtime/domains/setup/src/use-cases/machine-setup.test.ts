import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { readSnapshot } from '../data/machine-examples'
import type { TInstallDeps } from './install'
import {
  carryOutMachineSetup,
  planMachineSetup,
  type TMachinePlan,
} from './machine-setup'

const fixture = () => {
  const scratch = mkdtempSync(join(tmpdir(), 'machine-setup-'))
  const home = join(scratch, 'home')
  const root = join(scratch, 'repo')
  mkdirSync(home)
  mkdirSync(root)
  let questions: readonly string[] = []
  const deps = (
    answers: readonly (string | undefined)[] = [],
    overrides: Partial<TInstallDeps> = {},
  ) => {
    let pending = answers
    return {
      home,
      root,
      env: {},
      interactive: true,
      ask: (title: string, _fallback?: string) => {
        expect(readdirSync(home)).toEqual([])
        expect(readdirSync(root)).toEqual([])
        questions = [...questions, title]
        const answer = pending[0]
        pending = pending.slice(1)
        return Promise.resolve(answer)
      },
      ...overrides,
    }
  }
  return {
    home,
    root,
    get questions() {
      return questions
    },
    deps,
    [Symbol.dispose]: () => rmSync(scratch, { recursive: true, force: true }),
  }
}
const flags = { skip: false, update: false, yes: false }
const source = join(import.meta.dir, '../../../../../templates/machine/config')

for (const [answer, kind] of [
  ['', 'place'],
  ['YES', 'place'],
  [' n ', 'empty'],
  ['No', 'empty'],
  [undefined, 'place'],
] as const) {
  test(
    [
      `given first setup and answer ${String(answer)}`,
      `when planned and carried out`,
      `it should ${kind}`,
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      // when
      const plan = await planMachineSetup(f.deps(['', 'invalid', answer]))(
        flags,
      )
      const report = carryOutMachineSetup({ source, home: f.home })(plan)
      // then
      expect(plan).toEqual({
        kind,
        config: join(f.home, '.pi-crust/config'),
        directory: join(f.home, '.pi-crust'),
        named: false,
      })
      expect(f.questions).toEqual([
        'Machine directory, which holds machine configuration (config/) and run data (data/)',
        `Copy the example configurations into ${join(f.home, '.pi-crust/config')}? [Y/n]`,
        `Copy the example configurations into ${join(f.home, '.pi-crust/config')}? [Y/n]`,
      ])
      expect(readSnapshot(join(f.home, '.pi-crust/config'))).toEqual(
        kind === 'place' ? readSnapshot(source) : {},
      )
      expect(report.join('\n')).toContain(
        kind === 'place'
          ? 'machine examples: placed'
          : `machine configuration: created ${join(f.home, '.pi-crust/config')} with no examples — copy any you want by hand from ${resolve(source)}`,
      )
      expect(report.join('\n')).not.toContain('is not the default')
      const again = await planMachineSetup(f.deps([], { interactive: false }))(
        flags,
      )
      expect(again).toEqual({ kind: 'none' })
    },
  )
}

for (const answer of ['~', '~/elsewhere', 'relative', '/chosen-machine']) {
  test(
    [
      `given directory ${answer}`,
      `when planned`,
      `it should resolve an absolute directory and print working settings`,
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      const directory =
        answer === '~'
          ? f.home
          : answer.startsWith('~/')
            ? join(f.home, answer.slice(2))
            : resolve(f.root, answer)
      // when
      const plan = await planMachineSetup(f.deps([answer, 'n']))(flags)
      // Use an existing plan to demonstrate instructions without writing outside scratch.
      const report = carryOutMachineSetup({ source, home: f.home })({
        ...plan,
        kind: 'existing',
        config: join(directory, 'config'),
        directory,
        named: false,
      })
      // then
      expect(plan).toEqual({
        kind: 'empty',
        config: join(directory, 'config'),
        directory,
        named: false,
      })
      expect(report).toEqual([
        `  machine configuration: ${join(directory, 'config')} already exists, left untouched`,
        `  machine directory: ${directory} is not the default, so set both of these from now on,`,
        '  in the environment crust starts from or in .env or .env.local at or above each repository:',
        `    CRUST_MACHINE_CONFIG=${join(directory, 'config')}`,
        `    CRUST_DATA_DIR=${join(directory, 'data')}`,
        '  Until both are set, crust uses the default locations and crust init asks again.',
      ])
    },
  )
}

for (const mode of [
  'skip',
  'update',
  'yes',
  'refused',
  'named',
  'existing',
  'file',
  'symlink',
] as const) {
  test(
    [
      `given ${mode} setup`,
      `when planned`,
      `it should follow its decision row without unexpected questions`,
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      const config = join(f.home, '.pi-crust/config')
      if (['existing', 'file', 'symlink'].includes(mode)) {
        mkdirSync(join(f.home, '.pi-crust'))
        if (mode === 'existing') mkdirSync(config)
        if (mode === 'file') writeFileSync(config, 'owned')
        if (mode === 'symlink') symlinkSync(join(f.home, 'missing'), config)
      }
      const deps = f.deps(['n'], {
        interactive: mode !== 'refused',
        ...(mode === 'named' ? { env: { CRUST_MACHINE_CONFIG: config } } : {}),
      })
      // when
      const plan = await planMachineSetup(deps)({
        skip: mode === 'skip',
        update: mode === 'update',
        yes: mode === 'yes',
      })
      // then
      expect(plan.kind).toBe(
        mode === 'skip'
          ? 'skipped'
          : mode === 'yes'
            ? 'place'
            : mode === 'refused'
              ? 'refused'
              : mode === 'named'
                ? 'empty'
                : 'none',
      )
      expect(f.questions.length).toBe(mode === 'named' ? 1 : 0)
      if (mode === 'named')
        expect(carryOutMachineSetup({ source, home: f.home })(plan)[0]).toBe(
          `  machine configuration: using ${config}, named by CRUST_MACHINE_CONFIG`,
        )
      if (mode === 'skip')
        expect(carryOutMachineSetup({ source, home: f.home })(plan)).toEqual([
          '  machine level: skipped, CRUST_SKIP_MACHINE_CONFIG is true',
        ])
      if (mode === 'update' || mode === 'refused')
        expect(carryOutMachineSetup({ source, home: f.home })(plan)).toEqual([])
    },
  )
}

test(
  [
    'given a chosen existing config',
    'when planning',
    'it should ask only where and preserve every byte',
  ].join(', '),
  async () => {
    // given
    using f = fixture()
    const directory = join(f.root, 'chosen')
    const config = join(directory, 'config')
    mkdirSync(config, { recursive: true })
    writeFileSync(join(config, 'owned'), 'unchanged')
    const before = readSnapshot(config)
    // when
    const plan = await planMachineSetup(
      f.deps([], { ask: () => Promise.resolve(directory) }),
    )(flags)
    const report = carryOutMachineSetup({ source, home: f.home })(plan)
    // then
    expect(plan.kind).toBe('existing')
    expect(readSnapshot(config)).toEqual(before)
    expect(report[0]).toBe(
      `  machine configuration: ${config} already exists, left untouched`,
    )
  },
)

for (const kind of ['place', 'empty'] as const) {
  test(
    [
      `given a blocked target for ${kind}`,
      `when carried out`,
      `it should report failure without a partial config`,
    ].join(', '),
    () => {
      // given
      using f = fixture()
      const directory = join(f.root, 'block')
      writeFileSync(directory, 'blocker')
      const config = join(directory, 'config')
      const plan: TMachinePlan = { kind, config, directory, named: true }
      // when
      const report = carryOutMachineSetup({ source, home: f.home })(plan)
      // then
      expect(report[0]).toBe(
        `  machine configuration: using ${config}, named by CRUST_MACHINE_CONFIG`,
      )
      expect(report[1]).toContain(
        kind === 'place'
          ? `machine examples: not placed in ${config}`
          : `machine configuration: not created at ${config}`,
      )
      expect(report.join('\n')).not.toContain('is not the default')
      expect(existsSync(config)).toBe(false)
    },
  )
}
