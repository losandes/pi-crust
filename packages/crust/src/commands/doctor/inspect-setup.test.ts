import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { layersFixture } from '../../testing/config-layers'
import { inspectSetup } from './inspect-setup'

for (const flag of [false, true]) {
  test(
    [
      'given @SC3 competing repository selections',
      `when explicit flag=${flag}`,
      'it should prefer the flag over the eligible environment',
    ].join(', '),
    () => {
      // given
      using f = layersFixture()
      const missing = join(f.root, 'missing.toml')
      // when
      const actual = inspectSetup({
        version: '1',
        cwd: f.root,
        repositoryRoot: f.root,
        env: { ...f.env, CRUST_CONFIG: missing },
        ...(flag ? { config: f.repositoryPath } : {}),
      })
      // then
      expect(actual.config.path).toBe(flag ? f.repositoryPath : missing)
      expect(actual.config.valid).toBe(flag)
    },
  )
}

test(
  [
    'given @SC2 inert machine examples and a default HOME location',
    'when inspecting without a machine override',
    'it should count the directory as present without loading examples',
  ].join(', '),
  () => {
    // given
    using f = layersFixture()
    const directory = join(f.env.HOME, '.pi-crust/config')
    mkdirSync(directory, { recursive: true })
    writeFileSync(
      join(directory, 'crust.config.example.toml'),
      'NOT VALID TOML',
    )
    // when
    const actual = inspectSetup({
      version: '1',
      cwd: f.root,
      repositoryRoot: f.root,
      config: f.repositoryPath,
      env: {
        HOME: f.env.HOME,
        CRUST_PACKAGE_CONFIG: f.env.CRUST_PACKAGE_CONFIG,
      },
    })
    // then
    expect(actual.machine).toEqual({ config_dir: directory, present: true })
    expect(actual.config.valid).toBe(true)
  },
)

for (const state of [
  'valid',
  'malformed',
  'invalid',
  'missing',
  'warnings',
  'unknown',
] as const) {
  test(
    [
      'given @SC2 @SC6 a selected repository configuration',
      `when inspecting ${state}`,
      'it should distinguish validity from readable setup without leaking values',
    ].join(', '),
    () => {
      // given
      using f = layersFixture()
      const content = {
        valid: '',
        malformed: 'SECRET_MARKER = [broken',
        invalid: '[defaults.protected]\nread = "SECRET_MARKER"',
        missing: '',
        warnings: '[themes.custom]\nstylesheet = "x.css"',
        unknown:
          '[lifecycles.bad]\nstages = [{ name = "work", serial = ["SECRET_MARKER"] }]',
      }[state]
      writeFileSync(f.repositoryPath, content)
      const config =
        state === 'missing' ? join(f.root, 'missing.toml') : f.repositoryPath
      // when
      const actual = inspectSetup({
        version: '1',
        cwd: f.root,
        repositoryRoot: f.root,
        config,
        env: f.env,
        db: 'db',
      })
      // then
      expect(actual.repository.initialized).toBe(state !== 'missing')
      expect(actual.config.valid).toBe(
        state === 'valid' || state === 'warnings',
      )
      expect(actual.config.path).toBe(config)
      expect(actual.trace).toEqual(
        actual.config.valid ? { db_path: join(f.root, 'db') } : {},
      )
      expect(actual.config.warnings.length > 0).toBe(state === 'warnings')
      expect(JSON.stringify(actual)).not.toContain('SECRET_MARKER')
      expect(JSON.stringify(actual)).not.toContain('null')
      if (state === 'invalid')
        expect(actual.config.errors).toEqual([
          'the merged configuration rejects: defaults.protected.read; run crust config for the reason',
        ])
      if (state === 'unknown')
        expect(actual.config.errors).toEqual([
          'the catalogue is invalid; run crust list for the reason',
        ])
    },
  )
}

for (const state of [
  'absent',
  'present',
  'not-a-directory',
  'unlistable',
  'unreachable',
] as const) {
  test.skipIf(
    ['unlistable', 'unreachable'].includes(state) && process.getuid?.() === 0,
  )(
    [
      'given @SC2 a machine location',
      `when ${state}`,
      'it should map presence and diagnostics exactly',
    ].join(', '),
    () => {
      // given
      using f = layersFixture()
      const parent = join(f.root, 'locked')
      const directory =
        state === 'unreachable'
          ? join(parent, 'child')
          : join(f.root, 'machine')
      if (state === 'not-a-directory') writeFileSync(directory, '')
      if (state === 'present' || state === 'unlistable') mkdirSync(directory)
      if (state === 'unreachable') mkdirSync(parent)
      if (state === 'unlistable' || state === 'unreachable')
        chmodSync(state === 'unreachable' ? parent : directory, 0)
      try {
        // when
        const actual = inspectSetup({
          version: '1',
          cwd: f.root,
          repositoryRoot: f.root,
          config: f.repositoryPath,
          env: { ...f.env, CRUST_MACHINE_CONFIG: directory },
        })
        // then
        expect(actual.machine).toEqual({
          config_dir: directory,
          present: state === 'present' || state === 'unlistable',
        })
        const suffix = {
          absent: undefined,
          present: undefined,
          'not-a-directory': 'is not a directory',
          unlistable: 'cannot be read',
          unreachable: 'cannot be reached',
        }[state]
        if (suffix)
          expect(actual.config.errors[0]).toBe(
            `${directory}: the machine configuration location ${suffix}`,
          )
        else expect(actual.config.errors).toEqual([])
      } finally {
        if (state === 'unlistable' || state === 'unreachable')
          chmodSync(state === 'unreachable' ? parent : directory, 0o700)
      }
    },
  )
}

test.skipIf(process.getuid?.() === 0)(
  [
    'given @SC2 an unreadable repository file',
    'when inspected',
    'it should report an error without initialized setup',
  ].join(', '),
  () => {
    // given
    using f = layersFixture()
    chmodSync(f.repositoryPath, 0)
    try {
      // when
      const actual = inspectSetup({
        version: '1',
        cwd: f.root,
        repositoryRoot: f.root,
        config: f.repositoryPath,
        env: f.env,
      })
      // then
      expect(actual.repository.initialized).toBe(false)
      expect(actual.config.errors).toEqual([
        `${f.repositoryPath}: cannot be read (EACCES)`,
      ])
    } finally {
      chmodSync(f.repositoryPath, 0o600)
    }
  },
)

for (const source of [
  'flag',
  'environment',
  'data-environment',
  'configuration',
] as const) {
  test(
    [
      'given @SC3 competing database locations',
      `when selected by ${source}`,
      'it should apply the existing precedence',
    ].join(', '),
    () => {
      // given
      using f = layersFixture()
      writeFileSync(
        f.repositoryPath,
        `[defaults]\ndata_dir = "${join(f.root, 'configured')}"\n`,
      )
      const env = {
        ...f.env,
        ...(['flag', 'environment'].includes(source)
          ? { CRUST_DB: join(f.root, 'env.db') }
          : {}),
        ...(source === 'configuration'
          ? {}
          : { CRUST_DATA_DIR: join(f.root, 'data') }),
      }
      // when
      const actual = inspectSetup({
        version: '1',
        cwd: f.root,
        repositoryRoot: f.root,
        config: f.repositoryPath,
        env,
        ...(source === 'flag' ? { db: 'flag.db' } : {}),
      })
      // then
      expect(actual.trace.db_path).toBe(
        source === 'flag'
          ? join(f.root, 'flag.db')
          : source === 'environment'
            ? join(f.root, 'env.db')
            : join(
                f.root,
                source === 'configuration' ? 'configured' : 'data',
                'crust.db',
              ),
      )
    },
  )
}

test(
  [
    'given @SC2 @SC3 outside Git with CRUST_CONFIG',
    'when inspected',
    'it should ignore the implicit repository layer',
  ].join(', '),
  () => {
    // given
    using f = layersFixture()
    // when
    const actual = inspectSetup({
      version: '1',
      cwd: f.root,
      repositoryRoot: undefined,
      env: { ...f.env, CRUST_CONFIG: join(f.root, 'missing.toml') },
    })
    // then
    expect(actual.repository).toEqual({ detected: false, initialized: false })
    expect(actual.config).toEqual({ valid: true, errors: [], warnings: [] })
    expect(actual.machine.config_dir).toBe(resolve(f.env.CRUST_MACHINE_CONFIG))
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given @SC3 a bare Git repository and primary-worktree data setting',
    'when locating traces',
    'it should report only the safe location failure',
  ].join(', '),
  () => {
    // given
    using f = layersFixture()
    const bare = join(f.root, 'bare.git')
    expect(spawnSync('git', ['init', '--bare', bare]).status).toBe(0)
    // when
    const actual = inspectSetup({
      version: '1',
      cwd: bare,
      repositoryRoot: bare,
      config: f.repositoryPath,
      env: { ...f.env, CRUST_DATA_DIR: '{primary_worktree}/data' },
    })
    // then
    expect(actual.config.errors).toEqual([
      'the trace database location cannot be resolved from the data directory setting',
    ])
    expect(actual.trace).toEqual({})
  },
)
