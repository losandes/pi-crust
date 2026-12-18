import { expect, mock, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { COMMANDS } from '../src/commands'
import { PACKAGE_ROOT } from '../src/lib/system'
import { buildPackage, buildPackageWith, main } from './build-package'

const filesUnder = (dir: string): readonly string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? filesUnder(path) : [path]
  })

test.skipIf(SKIP_INTEGRATION)(
  [
    'given the source package and a marked output directory',
    'when built and rebuilt',
    'it should emit the complete installable package with its own executable manifest',
  ].join(', '),
  async () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-package-'))
    const out = join(dir, 'pkg')
    try {
      // when
      expect(await main(['--out', out])).toBe(0)
      const manifest = JSON.parse(
        readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'),
      )
      const actual = filesUnder(out)
        .map((path) => relative(out, path))
        .toSorted()
      const programs = [
        'runtime/cli.js',
        'apps/visualizer/server/index.js',
        'runtime/extensions/path-policy.js',
      ]
      const examples = filesUnder(
        join(PACKAGE_ROOT, 'templates/machine/config'),
      ).map((path) => relative(PACKAGE_ROOT, path))
      const assets = [
        ...filesUnder(join(PACKAGE_ROOT, 'src/config')).filter((path) =>
          path.endsWith('.toml'),
        ),
        ...filesUnder(join(PACKAGE_ROOT, 'src/prompts')).filter((path) =>
          path.endsWith('.md'),
        ),
      ].map((path) =>
        join('runtime', relative(join(PACKAGE_ROOT, 'src'), path)),
      )
      // then
      expect(actual).toEqual(
        [
          ...programs,
          ...assets,
          '.pi-crust-build',
          '.npmignore',
          'README.md',
          'docs/config.md',
          ...actual.filter((path) => path.startsWith('apps/visualizer/dist/')),
          'package.json',
          'templates/project/pi-crust.toml',
          'templates/project/env.pi-crust.example',
          ...examples,
          'LICENSE',
        ].toSorted(),
      )
      expect(
        JSON.parse(readFileSync(join(out, 'package.json'), 'utf8')),
      ).toEqual({
        name: '@polyn/pi-crust',
        version: manifest.version,
        description: manifest.description,
        homepage: manifest.homepage,
        repository: manifest.repository,
        license: manifest.license,
        keywords: manifest.keywords,
        type: 'module',
        bin: { crust: 'runtime/cli.js' },
        engines: { node: manifest.engines.node },
        dependencies: manifest.dependencies,
        publishConfig: { access: 'public' },
      })
      for (const path of actual.filter((path) => path.endsWith('.js'))) {
        expect(readFileSync(join(out, path), 'utf8')).not.toMatch(
          /(?:from\s*|import\s*\(|import\s*)['"]@polyn\/pi-crust-core/,
        )
      }
      expect(readFileSync(join(out, 'runtime/cli.js'), 'utf8')).toContain(
        'CREATE TABLE IF NOT EXISTS sessions',
      )
      expect(actual).toContain('apps/visualizer/dist/index.html')
      expect(
        actual.some((path) => path.startsWith('apps/visualizer/dist/assets/')),
      ).toBe(true)
      expect(readFileSync(join(out, '.npmignore'), 'utf8')).toBe(
        '.pi-crust-build\n',
      )
      expect(statSync(join(out, 'runtime/cli.js')).mode & 0o777).toBe(0o755)
      for (const path of programs.filter((path) =>
        readFileSync(
          path.startsWith('runtime/')
            ? join(
                PACKAGE_ROOT,
                path.replace(/^runtime\//, 'src/').replace(/\.js$/, '.ts'),
              )
            : resolve(PACKAGE_ROOT, '..', 'visualizer/server/index.ts'),
          'utf8',
        ).startsWith('#!/usr/bin/env bun\n'),
      )) {
        expect(readFileSync(join(out, path), 'utf8').split('\n')[0]).toBe(
          '#!/usr/bin/env node',
        )
      }
      for (const path of [
        ...assets,
        ...examples,
        'templates/project/pi-crust.toml',
        'templates/project/env.pi-crust.example',
        'LICENSE',
        'README.md',
        'docs/config.md',
      ])
        expect(readFileSync(join(out, path))).toEqual(
          readFileSync(
            ['LICENSE', 'README.md'].includes(path)
              ? resolve(PACKAGE_ROOT, '..', '..', path)
              : join(PACKAGE_ROOT, path.replace(/^runtime\//, 'src/')),
          ),
        )
      const dependencies = Object.keys(manifest.dependencies)
      for (const dependency of dependencies) {
        const target = join(out, 'node_modules', dependency)
        mkdirSync(dirname(target), { recursive: true })
        symlinkSync(
          join(PACKAGE_ROOT, 'node_modules', dependency),
          target,
          'dir',
        )
      }
      const version = spawnSync(
        'node',
        [join(out, 'runtime/cli.js'), '--version'],
        { encoding: 'utf8', env: { ...process.env, CRUST_HOME: '' } },
      )
      if (version.status !== 0)
        throw new Error(
          `Node smoke exited ${version.status}: ${version.stderr}`,
        )
      expect(version.status).toBe(0)
      expect(version.stdout).toBe(`${manifest.version}\n`)
      for (const command of COMMANDS) {
        const help = spawnSync(
          'node',
          [join(out, 'runtime/cli.js'), 'help', command.name],
          { encoding: 'utf8', env: { ...process.env, CRUST_HOME: '' } },
        )
        expect(help.status).toBe(0)
      }
      for (const dependency of dependencies)
        unlinkSync(join(out, 'node_modules', dependency))
      rmSync(join(out, 'node_modules'), { recursive: true })
      writeFileSync(join(out, 'stale'), 'old build')
      expect(await buildPackage(out)).toBe(0)
      expect(
        filesUnder(out)
          .map((path) => relative(out, path))
          .toSorted(),
      ).toEqual(actual)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
  60000,
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a scratch package build',
    'when the UI build fails',
    'it should target only the requested UI output and return failure',
  ].join(', '),
  async () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-package-ui-'))
    const out = join(dir, 'pkg')
    const runUi = mock(
      (_command: string, _args: readonly string[], _options: unknown) => ({
        status: 1,
      }),
    )
    try {
      // when
      const status = await buildPackageWith(runUi)(out)
      // then
      expect(status).toBe(1)
      expect(runUi.mock.calls).toEqual([
        [
          process.execPath,
          [
            'x',
            'vite',
            'build',
            '--outDir',
            join(out, 'apps/visualizer/dist'),
            '--emptyOutDir',
          ],
          { cwd: resolve(PACKAGE_ROOT, '..', 'visualizer'), stdio: 'inherit' },
        ],
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
  30000,
)

test(
  [
    'given an unmarked nonempty output or a file',
    'when building or parsing invalid arguments',
    'it should refuse without deleting user files',
  ].join(', '),
  async () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-package-refusal-'))
    const out = join(dir, 'pkg')
    mkdirSync(out)
    const owned = join(out, 'keep')
    writeFileSync(owned, 'user content')
    try {
      // when
      const refused = await buildPackage(out)
      const file = await buildPackage(owned)
      const invalid = await main(['--unknown'])
      // then
      expect(refused).toBe(2)
      expect(file).toBe(2)
      expect(invalid).toBe(2)
      expect(readFileSync(owned, 'utf8')).toBe('user content')
      expect(existsSync(out)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
