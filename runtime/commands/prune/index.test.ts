import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderUsage } from '../_args/render-usage'

const USAGE = renderUsage(command)

import { createTracer } from '../../domains/trace/index'
import { DEFAULT_DB, EXIT } from '../../lib/contracts/index'
import { configText } from '../../testing/config-document'
import { invokeDefinition } from '../../testing/definition-fixture.test'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../testing/terminal-capture'
import { COMMANDS } from '..'
import command from './index'

let capturedWarned: readonly string[] = []
const main = (argv: readonly string[]) =>
  invokeDefinition(
    command,
    {
      env: process.env,
      cwd: process.cwd(),
      repositoryRoot: process.cwd(),
      commands: COMMANDS,
    },
    (result) => {
      capturedWarned = result.warned
    },
  )(argv)

/*
 * prune.ts's own pure decisions (`parseAge`, `pruneVerdict`, `workspacesIn`)
 * are covered in domains/trace/src/use-cases/prune.test.ts. Nothing there
 * proved the entry point itself wires those decisions to a real database, a
 * real session directory, and the exit codes a caller branches on.
 */

const scratch = (): string => mkdtempSync(join(tmpdir(), 'crust-prune-'))

const DAY_MS = 86_400_000

/** A session row, backdated by `ageDays`, with an optional workspace. */
const aSession = (
  db: Database,
  runId: string,
  ageDays: number,
  status: string,
  workspaceRoot?: string,
): void => {
  const startedAt = new Date(Date.now() - ageDays * DAY_MS).toISOString()
  db.run(
    'INSERT INTO sessions (run_id, status, started_at, workspace_root) VALUES (?,?,?,?)',
    [runId, status, startedAt, workspaceRoot ?? null],
  )
}

test(
  [
    'given prune::main',
    'when --older-than is missing',
    'it should print the usage and return EXIT.USAGE',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      // when
      const actual = await main([])

      // then
      expect(actual).toEqual(EXIT.USAGE)
      expect(capturedWarned.join('\n')).toContain(USAGE)
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given prune::main',
    'when no database exists at the given path',
    'it should report there is nothing to prune and return EXIT.SUCCESS',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      const dir = scratch()
      const dbPath = join(dir, 'crust.db')

      // when
      const actual = await main(['14d', '--db', dbPath])

      // then
      expect(actual).toEqual(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('nothing to prune')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given prune::main',
    'when every run is younger than the given age',
    'it should report nothing is old enough and keep the session directory',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      const dir = scratch()
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.close()
      const db = new Database(dbPath)
      aSession(db, 'aaaa1111', 1, 'success')
      db.close()
      const sessionDir = join(dir, 'sessions', 'aaaa1111')
      mkdirSync(sessionDir, { recursive: true })

      // when
      const actual = await main(['14d', '--db', dbPath])

      // then
      expect(actual).toEqual(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('nothing older than 14d')
      expect(existsSync(sessionDir)).toBe(true)
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given prune::main',
    'when a run is old enough but --yes is absent',
    'it should print a dry preview and delete nothing',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      const dir = scratch()
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.close()
      const db = new Database(dbPath)
      aSession(db, 'bbbb2222', 30, 'success')
      // still waiting, however old: kept, and named in the preview too
      aSession(db, 'bbbb9999', 30, 'waiting')
      db.close()
      const sessionDir = join(dir, 'sessions', 'bbbb2222')
      mkdirSync(sessionDir, { recursive: true })

      // when
      const actual = await main(['14d', '--db', dbPath])

      // then
      expect(actual).toEqual(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('would prune')
      expect(terminalOutput()).toContain('bbbb2222')
      expect(terminalOutput()).toContain('keeping bbbb9999')
      expect(existsSync(sessionDir)).toBe(true)
      const remaining = new Database(dbPath)
        .query('SELECT run_id FROM sessions WHERE run_id = ?')
        .get('bbbb2222')
      expect(remaining).not.toBeNull()
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given prune::main',
    'when a run is old enough and --yes is given',
    'it should delete its session directory and its rows, and report it pruned',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      const dir = scratch()
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.close()
      const db = new Database(dbPath)
      aSession(db, 'cccc3333', 30, 'success')
      // a run that is still running must never be pruned, whatever its age
      aSession(db, 'dddd4444', 30, 'running')
      db.close()
      const doomedDir = join(dir, 'sessions', 'cccc3333')
      const keptDir = join(dir, 'sessions', 'dddd4444')
      mkdirSync(doomedDir, { recursive: true })
      mkdirSync(keptDir, { recursive: true })

      // when
      const actual = await main(['14d', '--db', dbPath, '--yes'])

      // then
      expect(actual).toEqual(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('pruned')
      expect(existsSync(doomedDir)).toBe(false)
      expect(existsSync(keptDir)).toBe(true)
      const verify = new Database(dbPath)
      expect(
        verify
          .query('SELECT run_id FROM sessions WHERE run_id = ?')
          .get('cccc3333'),
      ).toBeNull()
      expect(
        verify
          .query('SELECT run_id FROM sessions WHERE run_id = ?')
          .get('dddd4444'),
      ).not.toBeNull()
      verify.close()
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given prune::main',
    'when --tree narrows pruning to one working tree',
    'it should prune only that tree\u2019s old runs and remove its checks directory',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      const dir = scratch()
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.close()
      const db = new Database(dbPath)
      aSession(db, 'eeee5555', 30, 'success', '/repo/a')
      aSession(db, 'ffff6666', 30, 'success', '/repo/b')
      db.close()
      mkdirSync(join(dir, 'sessions', 'eeee5555'), { recursive: true })
      mkdirSync(join(dir, 'sessions', 'ffff6666'), { recursive: true })
      const checksDir = join(dir, 'checks', 'a')
      mkdirSync(checksDir, { recursive: true })
      writeFileSync(join(checksDir, 'last.log'), 'ok\n')

      // when
      const actual = await main([
        '14d',
        '--db',
        dbPath,
        '--tree',
        '/repo/a',
        '--yes',
      ])

      // then
      expect(actual).toEqual(EXIT.SUCCESS)
      expect(existsSync(join(dir, 'sessions', 'eeee5555'))).toBe(false)
      expect(existsSync(join(dir, 'sessions', 'ffff6666'))).toBe(true)
      expect(existsSync(checksDir)).toBe(false)
      const verify = new Database(dbPath)
      expect(
        verify
          .query('SELECT run_id FROM sessions WHERE run_id = ?')
          .get('eeee5555'),
      ).toBeNull()
      expect(
        verify
          .query('SELECT run_id FROM sessions WHERE run_id = ?')
          .get('ffff6666'),
      ).not.toBeNull()
      verify.close()
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given prune::main',
    'when no --db flag or CRUST_DB is given, but the configuration loads',
    'it should resolve the db path from the configuration and find nothing to prune',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      const dataDir = scratch()
      const configPath = join(dataDir, 'pi-crust.toml')
      writeFileSync(
        configPath,
        configText({
          defaults: { data_dir: dataDir },
          observability: {},
          agents: [],
        }),
      )
      const originalDb = process.env.CRUST_DB
      const originalConfig = process.env.CRUST_CONFIG
      const originalMachineConfig = process.env.CRUST_MACHINE_CONFIG
      delete process.env.CRUST_DB
      // biome-ignore lint/plugin/no-object-mutation: process.env is the external API defaultDbPath reads through configPathFromEnv
      process.env.CRUST_CONFIG = configPath
      // A machine-level pi-crust.toml must not be merged in — it would
      // override this test's own data_dir with whatever this developer
      // machine has set.
      // biome-ignore lint/plugin/no-object-mutation: process.env is the external API loadConfig reads through machineConfigPath
      process.env.CRUST_MACHINE_CONFIG = join(dataDir, 'no-such-machine-config')

      try {
        // when
        const actual = await main(['14d'])

        // then
        expect(actual).toEqual(EXIT.SUCCESS)
        expect(terminalOutput()).toContain('nothing to prune')
      } finally {
        if (originalDb === undefined) {
          delete process.env.CRUST_DB
        } else {
          // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
          process.env.CRUST_DB = originalDb
        }
        if (originalConfig === undefined) {
          delete process.env.CRUST_CONFIG
        } else {
          // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
          process.env.CRUST_CONFIG = originalConfig
        }
        if (originalMachineConfig === undefined) {
          delete process.env.CRUST_MACHINE_CONFIG
        } else {
          // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
          process.env.CRUST_MACHINE_CONFIG = originalMachineConfig
        }
      }
    } finally {
      restoreTerminal()
    }
  },
)

/*
 * DEFAULT_DB is RELATIVE, so the fallback resolves against the process's
 * working directory. Left at the repository root, this test prunes the
 * developer's own trace database and asserts against whatever that machine
 * happens to hold — it passed on an empty store and failed the moment a real
 * run was in it. The working directory is the thing under test here, so the
 * test moves to an empty one and the assertion names the path prune chose.
 */
test(
  [
    'given prune::main',
    'when no --db flag, no CRUST_DB, and the configuration cannot be read',
    'it should still fall back to the built-in default db path and find nothing to prune',
  ].join(', '),
  async () => {
    silenceTerminal()
    try {
      // given
      const originalDb = process.env.CRUST_DB
      const originalConfig = process.env.CRUST_CONFIG
      const originalCwd = process.cwd()
      delete process.env.CRUST_DB
      // biome-ignore lint/plugin/no-object-mutation: process.env is the external API defaultDbPath reads through configPathFromEnv
      process.env.CRUST_CONFIG = '/no/such/pi-crust.toml'
      process.chdir(scratch())

      try {
        // when
        const actual = await main(['14d'])

        // then
        expect(actual).toEqual(EXIT.SUCCESS)
        expect(terminalOutput()).toContain(
          `no trace database at ${DEFAULT_DB} — nothing to prune`,
        )
      } finally {
        process.chdir(originalCwd)
        if (originalDb === undefined) {
          delete process.env.CRUST_DB
        } else {
          // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
          process.env.CRUST_DB = originalDb
        }
        if (originalConfig === undefined) {
          delete process.env.CRUST_CONFIG
        } else {
          // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
          process.env.CRUST_CONFIG = originalConfig
        }
      }
    } finally {
      restoreTerminal()
    }
  },
)

for (const confirmed of [false, true]) {
  test(
    [
      'given old flat and grouped runs beside a newer grouped run',
      `when pruning with confirmation=${confirmed}`,
      'it should remove only confirmed old runs and retain grouping directories',
    ].join(', '),
    async () => {
      // given
      const { claimRunDirectory, registeredRepositoryPath, sessionsDirIn } =
        await import('../../../lib/run-directories/index')
      const { readFileSync, rmSync } = await import('node:fs')
      const root = scratch()
      const dbPath = join(root, 'crust.db')
      const store = { dbPath, sessionsDir: sessionsDirIn(root) }
      silenceTerminal()
      try {
        const paths = ['oldnew', 'newnew'].map((id) => {
          const result = claimRunDirectory(store)(id, [
            'group',
            'subgroup',
            'repo',
          ])
          if (result.status === 'error') throw result.error
          return result.data
        })
        const dirs = [...paths, join(store.sessionsDir, 'oldflat')]
        const keptDir = dirs[1]
        if (keptDir === undefined)
          throw new Error('fixture must include the newer grouped run')
        dirs.forEach((dir) => {
          mkdirSync(dir, { recursive: true })
          writeFileSync(join(dir, 'keep'), dir)
        })
        const tracer = createTracer(dbPath, join(root, 'events.jsonl'))
        tracer.close()
        const db = new Database(dbPath)
        aSession(db, 'oldnew', 30, 'success')
        aSession(db, 'newnew', 1, 'success')
        aSession(db, 'oldflat', 30, 'success')
        db.close()
        // when
        const actual = await main([
          '14d',
          '--db',
          dbPath,
          ...(confirmed ? ['--yes'] : []),
        ])
        // then
        expect(actual).toBe(0)
        expect(existsSync(dirs[0] ?? '')).toBe(!confirmed)
        expect(existsSync(dirs[2] ?? '')).toBe(!confirmed)
        expect(readFileSync(join(keptDir, 'keep'), 'utf8')).toBe(keptDir)
        expect(registeredRepositoryPath(store)('oldnew')).toEqual(
          confirmed ? undefined : ['group', 'subgroup', 'repo'],
        )
        const check = new Database(dbPath)
        expect(
          check.query('SELECT path FROM repository_directories').all(),
        ).toHaveLength(3)
        expect(check.query('SELECT run_id FROM sessions').all()).toHaveLength(
          confirmed ? 1 : 3,
        )
        check.close()
      } finally {
        restoreTerminal()
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
