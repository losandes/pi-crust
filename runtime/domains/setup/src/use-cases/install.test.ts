import { expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { machineConfigDir } from '../../../../lib/system'
import { resolveDataPaths } from '../../../workspace'
import { readSnapshot } from '../data/machine-examples'
import { main } from './install'

const MODES = [[], ['--refresh'], ['--force']] as const
const TEMPLATES = join(import.meta.dir, '../../../../../templates')
const filesUnder = (root: string): readonly string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
    .toSorted()

const fixture = () => {
  const scratch = mkdtempSync(join(tmpdir(), 'crust-install-'))
  const root = join(scratch, 'repository')
  const machineConfig = join(scratch, 'home/.pi-crust/config')
  mkdirSync(root)
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const home = join(scratch, 'home')
  const install = async (
    argv: readonly string[],
    repository = root,
    overrides: Partial<Parameters<typeof main>[0]> = {},
  ) => {
    let output: readonly string[] = []
    const status = await main({
      root: repository,
      templates: TEMPLATES,
      env: {},
      home,
      interactive: false,
      ask: () => {
        throw new Error('unexpected question')
      },
      write: (text) => (output = [...output, text]),
      warn: (text) => (output = [...output, text]),
      ...overrides,
    })(['--yes', ...argv])
    return { status, report: output.join('') }
  }
  return {
    root,
    home,
    machineConfig,
    put,
    install,
    [Symbol.dispose]: () => rmSync(scratch, { recursive: true, force: true }),
  }
}

for (const mode of [
  'invalid',
  'refused',
  'skip',
  'update',
  'interactive',
] as const) {
  test(
    [
      `given ${mode} first setup`,
      `when init runs`,
      `it should decide before writing`,
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      let questions: readonly string[] = []
      let output: readonly string[] = []
      const deps = {
        root: f.root,
        templates: TEMPLATES,
        home: f.home,
        env: {
          CRUST_SKIP_MACHINE_CONFIG:
            mode === 'invalid' || mode === 'update'
              ? 'wrong'
              : mode === 'skip'
                ? 'true'
                : '',
        },
        interactive: mode === 'interactive',
        ask: (title: string) => {
          expect(filesUnder(f.root)).toEqual([])
          expect(readSnapshot(f.home)).toBeUndefined()
          questions = [...questions, title]
          return Promise.resolve('')
        },
        write: (text: string) => (output = [...output, text]),
        warn: (text: string) => (output = [...output, text]),
      }
      // when
      const status = await main(deps)(
        mode === 'update' ? ['--refresh', '--update'] : [],
      )
      // then
      expect(status).toBe(mode === 'invalid' || mode === 'refused' ? 2 : 0)
      expect(questions.length).toBe(mode === 'interactive' ? 2 : 0)
      if (mode === 'invalid' || mode === 'refused') {
        expect(filesUnder(f.root)).toEqual([])
        expect(output.join('')).toContain('Nothing was changed.')
      } else
        expect(filesUnder(f.root)).toEqual([
          '.env.pi-crust.example',
          'pi-crust.toml',
        ])
      if (mode === 'invalid')
        expect(output.join('')).toContain(
          'CRUST_SKIP_MACHINE_CONFIG is "wrong"',
        )
      if (mode === 'refused')
        expect(output.join('')).toBe(
          'crust init: machine-level setup has questions to ask and no terminal is attached. Run crust init --yes to take the defaults, or set CRUST_SKIP_MACHINE_CONFIG=true to skip machine-level setup. Nothing was changed.\n',
        )
      if (mode !== 'interactive') expect(readSnapshot(f.home)).toBeUndefined()
    },
  )
}

for (const copy of ['yes', 'no'] as const) {
  test(
    [
      `given a non-default directory and copy answer ${copy}`,
      'when first setup runs and the printed settings are used',
      'it should carry out both answers and leave later setup quiet',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      const directory = join(f.root, 'machine')
      let answers: readonly string[] = [directory, copy]
      let output: readonly string[] = []
      const deps = {
        root: f.root,
        templates: TEMPLATES,
        home: f.home,
        env: {},
        interactive: true,
        ask: () => {
          const value = answers[0]
          answers = answers.slice(1)
          return Promise.resolve(value)
        },
        write: (text: string) => (output = [...output, text]),
        warn: (text: string) => (output = [...output, text]),
      }
      // when
      const first = await main(deps)([])
      const before = readSnapshot(join(directory, 'config'))
      const settings = Object.fromEntries(
        output
          .join('')
          .split('\n')
          .flatMap((line) => {
            const match =
              /^ {4}(CRUST_MACHINE_CONFIG|CRUST_DATA_DIR)=(.+)$/.exec(line)
            return match ? [[match[1], match[2]]] : []
          }),
      )
      output = []
      const next = await main({
        ...deps,
        env: settings,
        ask: () => {
          throw new Error('unexpected repeat question')
        },
      })([])
      // then
      expect(first).toBe(0)
      expect(next).toBe(0)
      expect(settings).toEqual({
        CRUST_MACHINE_CONFIG: join(directory, 'config'),
        CRUST_DATA_DIR: join(directory, 'data'),
      })
      expect(machineConfigDir(settings)).toBe(join(directory, 'config'))
      expect(
        resolveDataPaths(
          { defaults: { data_dir: '~/.pi-crust/data' } },
          f.root,
          settings,
        ),
      ).toEqual({
        dataDir: join(directory, 'data'),
        db: join(directory, 'data/crust.db'),
      })
      expect(before).toEqual(
        copy === 'yes' ? readSnapshot(join(TEMPLATES, 'machine/config')) : {},
      )
      expect(readSnapshot(join(directory, 'config'))).toEqual(before)
      expect(output.join('')).not.toContain('machine configuration:')
      expect(output.join('')).not.toContain('replaced:')
      expect(output.join('')).not.toContain('machine examples:')
    },
  )
}

for (const yes of [false, true]) {
  test(
    [
      `given existing machine configuration and invalid skip with yes=${yes}`,
      'when init runs',
      'it should reject the value before repository writes and preserve machine bytes',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      mkdirSync(f.machineConfig, { recursive: true })
      writeFileSync(join(f.machineConfig, 'owned'), 'mine')
      const before = readSnapshot(f.machineConfig)
      // when
      const status = await main({
        root: f.root,
        templates: TEMPLATES,
        env: { CRUST_SKIP_MACHINE_CONFIG: 'yes' },
        home: f.home,
        interactive: true,
        ask: () => {
          throw new Error('unexpected question')
        },
        write: () => undefined,
        warn: () => undefined,
      })(yes ? ['--yes'] : [])
      // then
      expect(status).toBe(2)
      expect(filesUnder(f.root)).toEqual([])
      expect(readSnapshot(f.machineConfig)).toEqual(before)
    },
  )
}

for (const argv of MODES) {
  test(
    [
      `given existing machine run data and flags ${argv.join(' ')}`,
      'when setup creates the machine configuration directory',
      'it should preserve run data and place every example',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      const data = join(dirname(f.machineConfig), 'data')
      mkdirSync(data, { recursive: true })
      writeFileSync(join(data, 'history'), 'run history\r\n')
      const before = readSnapshot(data)
      // when
      const { status } = await f.install(argv)
      // then
      expect(status).toBe(0)
      expect(readSnapshot(data)).toEqual(before)
      expect(readSnapshot(f.machineConfig)).toEqual(
        readSnapshot(join(TEMPLATES, 'machine/config')),
      )
    },
  )

  test(
    [
      `given deleted and edited examples and flags ${argv.join(' ')}`,
      'when setup runs in another repository',
      'it should leave the shared machine directory unchanged',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      await f.install([])
      const names = Object.keys(readSnapshot(f.machineConfig) ?? {})
      rmSync(join(f.machineConfig, names[0] ?? 'missing'))
      writeFileSync(join(f.machineConfig, names[1] ?? 'edited'), 'edited bytes')
      const before = readSnapshot(f.machineConfig)
      const repository = join(f.root, 'other')
      mkdirSync(repository)
      // when
      const { status, report } = await f.install(argv, repository)
      // then
      expect(status).toBe(0)
      expect(readSnapshot(f.machineConfig)).toEqual(before)
      expect(report).not.toContain('machine examples:')
    },
  )

  test(
    [
      `given an absent machine configuration and flags ${argv.join(' ')}`,
      'when setup runs',
      'it should place inert examples and name every placed path',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      const shipped = readSnapshot(join(TEMPLATES, 'machine/config'))
      // when
      const { status, report } = await f.install(argv)
      // then
      expect(status).toBe(0)
      expect(readSnapshot(f.machineConfig)).toEqual(shipped)
      expect(report).toContain(
        `machine examples: placed ${Object.keys(shipped ?? {}).length} file(s) in ${f.machineConfig}`,
      )
      for (const name of Object.keys(shipped ?? {}))
        expect(report).toContain(`+ ${join(f.machineConfig, name)}`)
    },
  )

  for (const state of [
    'empty',
    'complete',
    'edited',
    'partial',
    'active',
  ] as const) {
    test(
      [
        `given ${state} machine configuration and flags ${argv.join(' ')}`,
        'when setup runs again',
        'it should preserve all names and bytes without claiming placement',
      ].join(', '),
      async () => {
        // given
        using f = fixture()
        if (state === 'empty' || state === 'active')
          mkdirSync(f.machineConfig, { recursive: true })
        else await f.install([])
        if (state === 'edited')
          writeFileSync(
            join(
              f.machineConfig,
              Object.keys(readSnapshot(f.machineConfig) ?? {})[0] ?? 'edited',
            ),
            'edited',
          )
        if (state === 'partial')
          rmSync(
            join(
              f.machineConfig,
              Object.keys(readSnapshot(f.machineConfig) ?? {})[0] ?? 'missing',
            ),
          )
        if (state === 'active')
          writeFileSync(join(f.machineConfig, 'crust.config.toml'), '# mine\n')
        const before = readSnapshot(f.machineConfig)
        // when
        const { status, report } = await f.install(argv)
        // then
        expect(status).toBe(0)
        expect(readSnapshot(f.machineConfig)).toEqual(before)
        expect(report).not.toContain('machine examples:')
      },
    )
  }

  test(
    [
      `given a blocked machine parent and flags ${argv.join(' ')}`,
      'when setup runs',
      'it should still create repository configuration and explain the failed placement',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      mkdirSync(dirname(dirname(f.machineConfig)), { recursive: true })
      writeFileSync(dirname(f.machineConfig), 'blocker')
      // when
      const { status, report } = await f.install(argv)
      // then
      expect(status).toBe(0)
      expect(readFileSync(join(f.root, 'pi-crust.toml'))).toEqual(
        readFileSync(join(TEMPLATES, 'project/pi-crust.toml')),
      )
      expect(report).toContain(
        `machine examples: not placed in ${f.machineConfig}`,
      )
    },
  )

  test(
    [
      `given an empty directory and flags ${argv.join(' ')}`,
      'when setup runs',
      'it should write both project templates and explain credentials',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      // when
      const { status, report } = await f.install(argv)
      // then
      expect(status).toBe(0)
      expect(filesUnder(f.root)).toEqual([
        '.env.pi-crust.example',
        'pi-crust.toml',
      ])
      expect(readFileSync(join(f.root, 'pi-crust.toml'))).toEqual(
        readFileSync(join(TEMPLATES, 'project/pi-crust.toml')),
      )
      expect(report).toContain(`+ ${join(f.root, 'pi-crust.toml')}`)
      expect(report).toContain(
        'invoking environment or in .env or .env.local at the repository root',
      )
      expect(report).toContain(
        'references/config.md for the environment variables',
      )
      expect(report.includes('--force is deprecated')).toBe(
        argv.some((arg) => arg === '--force'),
      )
    },
  )

  for (const ignore of [
    'dist/\n',
    'dist/\n\n# crust runtime\n.pi-crust/data/\n',
  ]) {
    test(
      [
        `given existing ignore rules ${JSON.stringify(ignore)} and flags ${argv.join(' ')}`,
        'when setup runs',
        'it should preserve their bytes',
      ].join(', '),
      async () => {
        // given
        using f = fixture()
        f.put('.gitignore', ignore)
        // when
        const { status } = await f.install(argv)
        // then
        expect(status).toBe(0)
        expect(readFileSync(join(f.root, '.gitignore'), 'utf8')).toBe(ignore)
      },
    )
  }

  test(
    [
      `given repository configuration and flags ${argv.join(' ')}`,
      'when setup runs',
      'it should leave the configuration in place without changing any file',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      f.put('pi-crust.toml', '# repository settings\r\n')
      f.put(
        '.env.pi-crust.example',
        readFileSync(join(TEMPLATES, 'project/env.pi-crust.example'), 'utf8'),
      )
      const before = filesUnder(f.root)
      // when
      const { status, report } = await f.install(argv)
      // then
      expect(status).toBe(0)
      expect(filesUnder(f.root)).toEqual(before)
      expect(readFileSync(join(f.root, 'pi-crust.toml'), 'utf8')).toBe(
        '# repository settings\r\n',
      )
      expect(report).toContain(
        'left in place: 1 file(s) — setup never replaces an existing pi-crust.toml',
      )
    },
  )

  test(
    [
      `given an earlier credential example and flags ${argv.join(' ')}`,
      'when setup runs',
      'it should replace the example and report its ownership once',
    ].join(', '),
    async () => {
      // given
      using f = fixture()
      f.put('.env.pi-crust.example', 'KEY=repository\r\n')
      // when
      const { report } = await f.install(argv)
      // then
      expect(readFileSync(join(f.root, '.env.pi-crust.example'))).toEqual(
        readFileSync(join(TEMPLATES, 'project/env.pi-crust.example')),
      )
      const notices = report
        .split('\n')
        .filter((line) => line.includes('.env.pi-crust.example'))
      expect(notices).toEqual([
        `    ~ ${join(f.root, '.env.pi-crust.example')}`,
      ])
    },
  )
}

test(
  [
    'given obsolete stamped modules and run history',
    'when setup runs',
    'it should clean only the obsolete paths and preserve run history',
  ].join(', '),
  async () => {
    // given
    using f = fixture()
    f.put('.pi-crust/modules/x', 'obsolete')
    f.put('.pi-crust/data/keep', 'history')
    // when
    const { report } = await f.install([])
    // then
    expect(filesUnder(f.root)).toEqual([
      '.env.pi-crust.example',
      '.pi-crust/data/keep',
      'pi-crust.toml',
    ])
    expect(readFileSync(join(f.root, '.pi-crust/data/keep'), 'utf8')).toBe(
      'history',
    )
    expect(report).toContain('removed 1 path(s) the runtime no longer owns')
  },
)

test(
  [
    'given legacy configuration, prompts and a package pointer',
    'when setup runs',
    'it should preserve them and explain hand migration',
  ].join(', '),
  async () => {
    // given
    using f = fixture()
    const paths = [
      '.pi-crust/config/a',
      '.pi-crust/prompts/b',
      '.pi-crust/data/pi-crust-home',
    ]
    for (const path of paths) f.put(path, `repository-owned ${path}\r\n`)
    // when
    const { report } = await f.install([])
    // then
    for (const path of paths)
      expect(readFileSync(join(f.root, path), 'utf8')).toBe(
        `repository-owned ${path}\r\n`,
      )
    expect(report.split('no longer read, left untouched')).toHaveLength(4)
    expect(report.split('Migrate by hand')).toHaveLength(3)
  },
)
