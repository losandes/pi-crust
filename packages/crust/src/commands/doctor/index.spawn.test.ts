import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { DEFAULT_CONFIG_PATH } from '../../lib/contracts'

const cli = resolve(import.meta.dir, '../../cli.ts')
const listing = (root: string, relative = ''): readonly string[] =>
  readdirSync(root, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.name !== '.git' &&
        !['.bun', 'Library/Caches/bun', '.cache/bun'].includes(
          join(relative, entry.name),
        ),
    )
    .flatMap((entry) => {
      const path = join(relative, entry.name)
      return entry.isDirectory()
        ? listing(join(root, entry.name), path)
        : [path]
    })
    .toSorted()

for (const state of [
  'outside',
  'uninitialized',
  'initialized',
  'relative',
] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given @SC1 @SC2 @SC3 @SC4 @SC5 an isolated machine',
      `when doctor inspects ${state}`,
      'it should print exactly one read-only JSON report',
    ].join(', '),
    () => {
      // given
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'doctor-spawn-')))
      try {
        const env = {
          PATH: process.env.PATH,
          HOME: root,
          CRUST_MACHINE_CONFIG: join(root, '.pi-crust/config'),
          PI_PATH: join(root, 'no-pi'),
          CRUST_HOME: '',
        }
        if (state !== 'outside')
          expect(spawnSync('git', ['init', '-q', root], { env }).status).toBe(0)
        if (state === 'initialized')
          writeFileSync(join(root, DEFAULT_CONFIG_PATH), '')
        if (state === 'relative') {
          writeFileSync(join(root, 'chosen.toml'), '')
          mkdirSync(join(root, 'sub'))
        }
        const before = listing(root)
        const cwd = state === 'relative' ? join(root, 'sub') : root
        // when
        const actual = spawnSync(
          'bun',
          [
            cli,
            'doctor',
            '--json',
            ...(state === 'relative' ? ['--config', 'chosen.toml'] : []),
          ],
          {
            cwd,
            env: {
              ...env,
              ...(state === 'relative' ? { CRUST_DB: 'relative.db' } : {}),
            },
            encoding: 'utf8',
          },
        )
        const version = spawnSync('bun', [cli, '--version'], {
          cwd,
          env,
          encoding: 'utf8',
        })
        // then
        expect(actual.status).toBe(0)
        expect(actual.stderr).toBe('')
        const report = JSON.parse(actual.stdout)
        expect(actual.stdout).toBe(`${JSON.stringify(report, undefined, 2)}\n`)
        expect(actual.stdout).not.toContain('\u001B')
        expect(report.schema_version).toBe(1)
        expect(report.repository).toEqual(
          state === 'outside'
            ? { detected: false, initialized: false }
            : {
                detected: true,
                initialized: state === 'initialized' || state === 'relative',
                root,
              },
        )
        expect(report.config.valid).toBe(true)
        expect(report.config.path).toBe(
          state === 'outside'
            ? undefined
            : join(
                root,
                state === 'relative' ? 'chosen.toml' : DEFAULT_CONFIG_PATH,
              ),
        )
        expect(report.machine.present).toBe(false)
        expect(report.cli.version).toBe(version.stdout.trim())
        expect(version.status).toBe(0)
        if (state === 'relative')
          expect(report.trace.db_path).toBe(join(root, 'relative.db'))
        expect(existsSync(join(root, '.pi-crust'))).toBe(false)
        expect(listing(root)).toEqual(before)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

for (const args of [
  ['doctor', '--zz'],
  ['doctor', 'extra'],
  ['list', '--zz'],
  ['list', 'extra'],
]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given @SC8 invalid discovery usage',
      `when invoking ${args.join(' ')}`,
      'it should write only a usage diagnostic',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'doctor-usage-'))
      try {
        // when
        const actual = spawnSync('bun', [cli, ...args], {
          cwd: root,
          env: { PATH: process.env.PATH, HOME: root, CRUST_HOME: '' },
          encoding: 'utf8',
        })
        // then
        expect(actual.status).toBe(2)
        expect(actual.stdout).toBe('')
        expect(actual.stderr).toContain('usage: crust')
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
