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
import { main } from './install'
import { readSnapshot } from './machine-examples'

const MODES = [[], ['--refresh'], ['--force']] as const
const TEMPLATES = join(import.meta.dir, '../templates')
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
  const install = (argv: readonly string[], repository = root) => {
    let output: readonly string[] = []
    const status = main({
      root: repository,
      templates: TEMPLATES,
      machineConfig,
      write: (text) => (output = [...output, text]),
    })(argv)
    return { status, report: output.join('') }
  }
  return {
    root,
    machineConfig,
    put,
    install,
    [Symbol.dispose]: () => rmSync(scratch, { recursive: true, force: true }),
  }
}

for (const argv of MODES) {
  test(
    [
      `given existing machine run data and flags ${argv.join(' ')}`,
      'when setup creates the machine configuration directory',
      'it should preserve run data and place every example',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      const data = join(dirname(f.machineConfig), 'data')
      mkdirSync(data, { recursive: true })
      writeFileSync(join(data, 'history'), 'run history\r\n')
      const before = readSnapshot(data)
      // when
      const { status } = f.install(argv)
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
    () => {
      // given
      using f = fixture()
      f.install([])
      const names = Object.keys(readSnapshot(f.machineConfig) ?? {})
      rmSync(join(f.machineConfig, names[0] ?? 'missing'))
      writeFileSync(join(f.machineConfig, names[1] ?? 'edited'), 'edited bytes')
      const before = readSnapshot(f.machineConfig)
      const repository = join(f.root, 'other')
      mkdirSync(repository)
      // when
      const { status, report } = f.install(argv, repository)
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
    () => {
      // given
      using f = fixture()
      const shipped = readSnapshot(join(TEMPLATES, 'machine/config'))
      // when
      const { status, report } = f.install(argv)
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
      () => {
        // given
        using f = fixture()
        if (state === 'empty' || state === 'active')
          mkdirSync(f.machineConfig, { recursive: true })
        else f.install([])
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
        const { status, report } = f.install(argv)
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
    () => {
      // given
      using f = fixture()
      mkdirSync(dirname(dirname(f.machineConfig)), { recursive: true })
      writeFileSync(dirname(f.machineConfig), 'blocker')
      // when
      const { status, report } = f.install(argv)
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
      'it should write only the repository configuration and explain credentials',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      // when
      const { status, report } = f.install(argv)
      // then
      expect(status).toBe(0)
      expect(filesUnder(f.root)).toEqual(['pi-crust.toml'])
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
      () => {
        // given
        using f = fixture()
        f.put('.gitignore', ignore)
        // when
        const { status } = f.install(argv)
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
    () => {
      // given
      using f = fixture()
      f.put('pi-crust.toml', '# repository settings\r\n')
      const before = filesUnder(f.root)
      // when
      const { status, report } = f.install(argv)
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
      'it should preserve the example and announce its ownership once',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.put('.env.pi-crust.example', 'KEY=repository\r\n')
      // when
      const { report } = f.install(argv)
      // then
      expect(readFileSync(join(f.root, '.env.pi-crust.example'), 'utf8')).toBe(
        'KEY=repository\r\n',
      )
      const notices = report
        .split('\n')
        .filter((line) => line.includes('.env.pi-crust.example'))
      expect(notices).toEqual([
        `  ${join(f.root, '.env.pi-crust.example')}: no longer written or refreshed by pi-crust; safe to delete.`,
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
  () => {
    // given
    using f = fixture()
    f.put('.pi-crust/modules/x', 'obsolete')
    f.put('.pi-crust/data/keep', 'history')
    // when
    const { report } = f.install([])
    // then
    expect(filesUnder(f.root)).toEqual(['.pi-crust/data/keep', 'pi-crust.toml'])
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
  () => {
    // given
    using f = fixture()
    const paths = [
      '.pi-crust/config/a',
      '.pi-crust/prompts/b',
      '.pi-crust/data/pi-crust-home',
    ]
    for (const path of paths) f.put(path, `repository-owned ${path}\r\n`)
    // when
    const { report } = f.install([])
    // then
    for (const path of paths)
      expect(readFileSync(join(f.root, path), 'utf8')).toBe(
        `repository-owned ${path}\r\n`,
      )
    expect(report.split('no longer read, left untouched')).toHaveLength(4)
    expect(report.split('Migrate by hand')).toHaveLength(3)
  },
)
