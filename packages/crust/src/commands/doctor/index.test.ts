import { expect, test } from 'bun:test'
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { doctorCommand } from './index'
import { inspectSetup } from './inspect-setup'
import { renderDoctor } from './render-doctor'

for (const configFlag of [false, true]) {
  for (const dbFlag of [false, true]) {
    test(
      [
        'given @SC3 optional doctor path flags and environment defaults',
        `when config flag=${configFlag} and db flag=${dbFlag}`,
        'it should forward supplied paths and resolve omitted options from the environment',
      ].join(', '),
      async () => {
        // given
        using f = configurationFixture()
        writeFileSync(join(f.root, 'package.json'), '{"version":"9.9.9"}')
        const command = doctorCommand({ packageRoot: f.root })
        const ports = {
          ...f.ports,
          env: {
            ...f.ports.env,
            CRUST_CONFIG: configFlag ? join(f.root, 'missing.toml') : f.config,
            CRUST_DB: join(f.root, 'environment.db'),
          },
        }
        // when
        const actual = await runDefinition(
          command,
          ports,
        )([
          '--json',
          ...(configFlag ? ['--config', f.config] : []),
          ...(dbFlag ? ['--db', 'flag.db'] : []),
        ])
        // then
        expect(actual.code).toBe(0)
        expect(actual.warned).toEqual([])
        expect(actual.said).toHaveLength(1)
        const report = JSON.parse(actual.said[0] ?? '')
        expect(report.config.path).toBe(f.config)
        expect(report.trace.db_path).toBe(
          join(f.root, dbFlag ? 'flag.db' : 'environment.db'),
        )
      },
    )
  }
}

for (const state of ['valid', 'malformed', 'invalid-settings'] as const) {
  test(
    [
      'given @SC1 @SC6 @SC7 a repository config',
      `when both doctor forms inspect ${state}`,
      'it should serialize one shared safe report with matching status',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      writeFileSync(join(f.root, 'package.json'), '{"version":"9.9.9"}')
      if (state !== 'valid')
        writeFileSync(
          f.config,
          state === 'malformed'
            ? 'SECRET_MARKER = [broken'
            : '[defaults.protected]\nread = "SECRET_MARKER"',
        )
      const command = doctorCommand({ packageRoot: f.root })
      const ports = {
        ...f.ports,
        env: { ...f.ports.env, UNRELATED: 'ENV_SECRET_MARKER' },
      }
      const report = inspectSetup({
        ...ports,
        config: f.config,
        version: '9.9.9',
      })
      // when
      const json = await runDefinition(
        command,
        ports,
      )(['--config', f.config, '--json'])
      const text = await runDefinition(command, ports)(['--config', f.config])
      // then
      expect(json.code).toBe(state === 'valid' ? 0 : 1)
      expect(text.code).toBe(json.code)
      expect(json.said).toEqual([JSON.stringify(report, undefined, 2)])
      expect(text.said).toEqual([renderDoctor(report)])
      expect(json.warned).toEqual([])
      expect(text.warned).toEqual([])
      expect(JSON.stringify([json, text])).not.toContain('SECRET_MARKER')
      expect(report.cli.version).toBe('9.9.9')
      for (const error of report.config.errors)
        expect(text.said[0]).toContain(error)
    },
  )
}

test(
  [
    'given @SC4 a missing package manifest',
    'when doctor resolves the running version',
    'it should warn without a misleading report',
  ].join(', '),
  async () => {
    // given
    using f = configurationFixture()
    const command = doctorCommand({ packageRoot: join(f.root, 'missing') })
    // when
    const actual = await runDefinition(
      command,
      f.ports,
    )(['--config', f.config, '--json'])
    // then
    expect(actual.code).toBe(1)
    expect(actual.said).toEqual([])
    expect(actual.warned).toHaveLength(1)
    expect(actual.warned[0]).toContain(
      'crust doctor: cannot read a version from',
    )
  },
)

test(
  [
    'given @SC5 an existing disposable trace database',
    'when both doctor forms run',
    'it should leave bytes timestamps and companion files unchanged and create no data directory',
  ].join(', '),
  async () => {
    // given
    using f = configurationFixture()
    writeFileSync(join(f.root, 'package.json'), '{"version":"9.9.9"}')
    const db = join(f.root, 'crust.db')
    createTracer(db, join(f.root, 'events.jsonl')).close()
    const bytes = readFileSync(db)
    const modified = statSync(db).mtimeMs
    const files = readdirSync(f.root).toSorted()
    const command = doctorCommand({ packageRoot: f.root })
    // when
    const invoke = runDefinition(command, {
      ...f.ports,
      env: { ...f.ports.env, CRUST_DB: db },
    })
    const results = [
      await invoke(['--config', f.config]),
      await invoke(['--config', f.config, '--json']),
    ]
    const absent = join(f.root, 'absent-data')
    const fresh = await runDefinition(command, {
      ...f.ports,
      env: { ...f.ports.env, CRUST_DATA_DIR: absent },
    })(['--config', f.config, '--json'])
    // then
    expect(results.map((result) => result.code)).toEqual([0, 0])
    expect(fresh.code).toBe(0)
    expect(readFileSync(db)).toEqual(bytes)
    expect(statSync(db).mtimeMs).toBe(modified)
    expect(readdirSync(f.root).toSorted()).toEqual(files)
    expect(existsSync(absent)).toBe(false)
  },
)
