import { expect, test } from 'bun:test'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'smol-toml'
import { readSnapshot } from '../runtime/domains/setup'
import { SKIP_INTEGRATION } from '../runtime/testing/integration'
import { FRESH_INSTALL_FILES, installFaults } from './install-faults'

const MODES = [[], ['--refresh'], ['--force']] as const
const put = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const filesUnder = (root: string): readonly string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
    .toSorted()

const fixture = () => {
  const scratch = realpathSync(
    mkdtempSync(join(tmpdir(), 'crust-install-toml-')),
  )
  const home = join(import.meta.dir, '..')
  const userHome = join(scratch, 'user')
  const root = join(scratch, 'repository')
  mkdirSync(root)
  return {
    root,
    home,
    userHome,
    install: (...args: readonly string[]) =>
      execFileSync(
        'bun',
        [join(home, 'runtime/cli.ts'), 'init', '--yes', ...args],
        {
          cwd: root,
          env: {
            ...process.env,
            CRUST_HOME: '',
            HOME: userHome,
            CRUST_MACHINE_CONFIG: '',
            CRUST_SKIP_MACHINE_CONFIG: '',
          },
          encoding: 'utf8',
        },
      ),
    make: (...args: readonly string[]) =>
      spawnSync(
        'bun',
        [
          join(home, 'runtime/domains/setup/src/use-cases/make-config.ts'),
          ...args,
        ],
        {
          cwd: root,
          env: {
            ...process.env,
            CRUST_HOME: '',
            HOME: userHome,
            CRUST_MACHINE_CONFIG: '',
            CRUST_SKIP_MACHINE_CONFIG: '',
          },
          encoding: 'utf8',
        },
      ),
    [Symbol.dispose]: () => rmSync(scratch, { recursive: true, force: true }),
  }
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a scratch home shared by two repositories',
    'when first setup is followed by another setup after editing examples',
    'it should place all examples once and preserve machine changes across repositories',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    const directory = join(f.userHome, '.pi-crust/config')
    // when
    const report = f.install()
    const first = readSnapshot(directory)
    const names = Object.keys(first ?? {})
    rmSync(join(directory, names[0] ?? 'missing'))
    writeFileSync(join(directory, names[1] ?? 'edited'), '# edited\n')
    const before = readSnapshot(directory)
    const other = join(f.root, 'other')
    mkdirSync(other)
    const second = execFileSync(
      'bun',
      [join(f.home, 'runtime/cli.ts'), 'init', '--yes'],
      {
        cwd: other,
        env: {
          ...process.env,
          CRUST_HOME: '',
          HOME: f.userHome,
          CRUST_MACHINE_CONFIG: '',
          CRUST_SKIP_MACHINE_CONFIG: '',
        },
        encoding: 'utf8',
      },
    )
    // then
    expect(first).toEqual(
      readSnapshot(join(f.home, 'templates/machine/config')),
    )
    expect(report).toContain('machine examples: placed')
    expect(readSnapshot(directory)).toEqual(before)
    expect(second).not.toContain('machine examples:')
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a scratch machine directory override',
    'when setup runs',
    'it should place examples there without creating the default machine directory',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    const directory = join(f.root, 'elsewhere/config')
    // when
    execFileSync('bun', [join(f.home, 'runtime/cli.ts'), 'init', '--yes'], {
      cwd: f.root,
      env: {
        ...process.env,
        CRUST_HOME: '',
        HOME: f.userHome,
        CRUST_MACHINE_CONFIG: directory,
        CRUST_SKIP_MACHINE_CONFIG: '',
      },
    })
    // then
    expect(readSnapshot(directory)).toEqual(
      readSnapshot(join(f.home, 'templates/machine/config')),
    )
    expect(existsSync(join(f.userHome, '.pi-crust'))).toBe(false)
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an unconfigured scratch repository',
    'when first setup places the examples',
    'it should leave effective settings and the catalogue byte-identical',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    const {
      CRUST_CONFIG: _config,
      CRUST_PACKAGE_CONFIG: _package,
      CRUST_MACHINE_CONFIG: _machine,
      ...env
    } = process.env
    const outputs = () =>
      ['config', 'list'].map((name) =>
        execFileSync(
          'bun',
          [join(f.home, 'runtime/cli.ts'), name, '--config', 'pi-crust.toml'],
          {
            cwd: f.root,
            env: { ...env, HOME: f.userHome },
            encoding: 'utf8',
          },
        ),
      )
    const before = outputs()
    // when
    f.install()
    const after = outputs()
    // then
    expect(after).toEqual(before)
  },
)

for (const args of MODES) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given a fresh repository and installer flags ${args.join(' ')}`,
      'when installed',
      'it should create both project templates with one empty TOML configuration',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      // when
      const report = f.install(...args)
      const installed = readFileSync(join(f.root, 'pi-crust.toml'), 'utf8')
      const files = filesUnder(f.root)
      // then
      expect(files).toEqual(FRESH_INSTALL_FILES)
      expect(parse(installed)).toEqual({})
      expect(
        installFaults({
          example: readFileSync(join(f.root, '.env.pi-crust.example'), 'utf8'),
          exampleTemplate: readFileSync(
            join(f.home, 'templates/project/env.pi-crust.example'),
            'utf8',
          ),
          files,
          installed,
          template: readFileSync(
            join(f.home, 'templates/project/pi-crust.toml'),
            'utf8',
          ),
        }),
      ).toEqual([])
      expect(report.includes('--force is deprecated')).toBe(
        args.some((arg) => arg === '--force'),
      )
    },
  )

  test.skipIf(SKIP_INTEGRATION)(
    [
      `given @SC3 an edited repository TOML file and legacy files, flags ${args.join(' ')}`,
      'when reinstalled twice',
      'it should leave all repository configuration and prompt bytes unchanged and announce hand migration',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.install()
      const paths = [
        'pi-crust.toml',
        '.pi-crust/config/crust.config.yaml',
        '.pi-crust/config/nested/custom.toml',
        '.pi-crust/config/roster.example.yaml',
        '.pi-crust/config/theme.css',
        '.pi-crust/prompts/plan/system.md',
        '.pi-crust/prompts/example/user.md',
      ]
      paths.forEach((path) => {
        put(join(f.root, path), `repository-owned ${path}\r\n`)
      })
      const before = paths.map((path) => readFileSync(join(f.root, path)))
      // when
      const reports = [f.install(...args), f.install(...args)]
      // then
      expect(paths.map((path) => readFileSync(join(f.root, path)))).toEqual(
        before,
      )
      for (const report of reports) {
        expect(report).toContain('no longer read, left untouched')
        expect(report).toContain('Migrate by hand')
        expect(report).toContain('references/config.md')
        expect(report).not.toContain('added to config/')
        expect(report).not.toContain('left to the repository (config/)')
      }
    },
  )

  test.skipIf(SKIP_INTEGRATION)(
    [
      `given an edited credential example and flags ${args.join(' ')}`,
      'when reinstalling',
      'it should refresh its bytes and report replacement',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.install()
      put(join(f.root, '.env.pi-crust.example'), 'KEY=repository\r\n')
      // when
      const report = f.install(...args)
      // then
      expect(readFileSync(join(f.root, '.env.pi-crust.example'))).toEqual(
        readFileSync(join(f.home, 'templates/project/env.pi-crust.example')),
      )
      expect(report).toContain(
        'replaced: 1 file(s) — template-owned and out of date',
      )
    },
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given make-config and a repository-owned TOML file',
    'when generated with and without force',
    'it should refuse replacement by default and replace only when explicitly forced',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    // when
    const created = f.make()
    put(join(f.root, 'pi-crust.toml'), '# repository settings\r\n')
    const refused = f.make()
    const unchanged = readFileSync(join(f.root, 'pi-crust.toml'), 'utf8')
    const forced = f.make('--force')
    // then
    expect(created.status).toBe(0)
    expect(refused.status).toBe(1)
    expect(unchanged).toBe('# repository settings\r\n')
    expect(forced.status).toBe(0)
    expect(readFileSync(join(f.root, 'pi-crust.toml'), 'utf8')).toBe(
      readFileSync(join(f.home, 'templates/project/pi-crust.toml'), 'utf8'),
    )
  },
)
