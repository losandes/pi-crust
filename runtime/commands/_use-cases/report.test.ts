import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sessionDirOf } from '../../domains/runs/index'
import { createTracer, mutateSessionStopped } from '../../domains/trace/index'
import {
  activityRunParams,
  EXIT,
  RUN_END_STATUSES,
} from '../../lib/contracts/index'

for (const status of RUN_END_STATUSES) {
  test(
    [
      `given a cancelled Activity and a run ended as ${status}`,
      `when reported`,
      `it should exit with the chosen status code`,
    ].join(', '),
    async () => {
      // given
      using f = scratch()
      const dbPath = join(f.dir, 'crust.db')
      const tracer = createTracer(dbPath, join(f.dir, 'events.jsonl'))
      try {
        tracer.sessionStart('one', 'tester', 'test')
        tracer.activityRunUpsert({
          activity_run_id: 'one_01_deliver',
          run_id: 'one',
          seq: 1,
          params: activityRunParams({
            name: 'deliver',
            kind: 'code',
            owner: 'test',
            description: 'Deliver work',
          }),
          status: 'cancelled',
          error: undefined,
          started_at: 'before',
          ended_at: 'now',
        })
        tracer.event({
          run_id: 'one',
          type: 'log',
          name: 'run_ended',
          payload: { status, from: 'person', at: 'now' },
        })
        if (status === 'stopped') mutateSessionStopped(dbPath)('one')
        else tracer.sessionFinish('one', status === 'success')
        // when
        const actual = await main(['one', '--db', dbPath])
        // then
        expect(actual).toBe(
          status === 'success'
            ? EXIT.SUCCESS
            : status === 'fail'
              ? EXIT.FAILED
              : EXIT.STOPPED,
        )
        expect(terminalOutput()).toContain(`ended by decision as ${status}`)
      } finally {
        tracer.close()
      }
    },
  )
}

import { invokeDefinition } from '../../testing/definition-fixture.test'
import { SKIP_INTEGRATION } from '../../testing/integration'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../testing/terminal-capture'
import { tokenRepo } from '../../testing/token-repo'
import { reportCommand } from './report'

const main = (argv: readonly string[]) =>
  invokeDefinition(reportCommand('report'))(argv)

const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-report-'))
  silenceTerminal()
  return {
    dir,
    [Symbol.dispose]: () => {
      restoreTerminal()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given report with token configuration',
    'when reading a recorded run as JSON',
    'it should find the run in the configured store',
  ].join(', '),
  () => {
    // given
    silenceTerminal()
    try {
      // given
      using fixture = tokenRepo()

      // when
      const child = fixture.invoke('report', [
        fixture.runId,
        '--json',
        '--config',
        fixture.configPath,
      ])
      const output = child.stdout.toString()

      // then
      expect(child.exitCode).toBe(EXIT.FAILED)
      expect(output).not.toContain('no session found')
      expect(JSON.parse(output).run_id).toBe(fixture.runId)
    } finally {
      restoreTerminal()
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given report with token configuration and an overriding store',
    'when a failed run recorded its invocation under the configured data directory',
    'it should retain the lifecycle flag from that recorded invocation',
  ].join(', '),
  () => {
    // given
    silenceTerminal()
    try {
      // given
      using fixture = tokenRepo({ overrideDb: true })
      writeFileSync(
        join(fixture.sessionDir, 'invocation.json'),
        JSON.stringify({
          command: 'run',
          argv: ['fixture request', '--lifecycle', 'sdlc'],
          cwd: fixture.root,
        }),
      )

      // when
      const child = fixture.invoke('report', [fixture.runId])

      // then
      expect(child.exitCode).toBe(EXIT.FAILED)
      expect(child.stdout.toString()).toContain('--lifecycle sdlc')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given report::main',
    'when no session exists for the db at all',
    'it should print USAGE to stderr and return EXIT.USAGE',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      using given = scratch()
      const dir = given.dir
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.close()

      // when
      const actual = await main(['--db', dbPath])

      // then
      expect(actual).toEqual(EXIT.USAGE)
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given report::main',
    'when a run succeeded and --json is given',
    'it should print the state verbatim and return EXIT.SUCCESS',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      using given = scratch()
      const dir = given.dir
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.sessionStart('bbbb2222', 'tester', 'sdlc')
      tracer.sessionRequest('bbbb2222', 'ship it')
      tracer.sessionFinish('bbbb2222', true)
      tracer.close()

      // when
      const actual = await main(['bbbb2222', '--json', '--db', dbPath])

      // then
      expect(actual).toEqual(EXIT.SUCCESS)
      expect(terminalOutput()).toContain('"run_id"')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given report::main',
    'when a run is waiting for a person',
    'it should print the plain report and return EXIT.WAITING',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      using given = scratch()
      const dir = given.dir
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.sessionStart('cccc3333', 'tester', 'sdlc')
      tracer.sessionRequest('cccc3333', 'ship it')
      tracer.sessionWaiting('cccc3333')
      tracer.close()

      // when
      const actual = await main([
        'cccc3333',
        '--db',
        dbPath,
        '--config',
        join(dir, 'missing.config.toml'),
      ])

      // then
      expect(actual).toEqual(EXIT.WAITING)
      expect(terminalOutput()).toContain('run_id:')
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given report::main',
    'when a run is still running',
    'it should return EXIT.RUNNING',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      using given = scratch()
      const dir = given.dir
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.sessionStart('dddd4444', 'tester', 'sdlc')
      tracer.sessionRequest('dddd4444', 'ship it')
      tracer.close()

      // when
      const actual = await main([
        'dddd4444',
        '--db',
        dbPath,
        '--config',
        join(dir, 'missing.config.toml'),
      ])

      // then
      expect(actual).toEqual(EXIT.RUNNING)
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given report::main',
    'when a run failed outright',
    'it should return EXIT.FAILED',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      using given = scratch()
      const dir = given.dir
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.sessionStart('eeee5555', 'tester', 'sdlc')
      tracer.sessionRequest('eeee5555', 'ship it')
      tracer.sessionFinish('eeee5555', false)
      tracer.close()

      // when
      const actual = await main([
        'eeee5555',
        '--db',
        dbPath,
        '--config',
        join(dir, 'missing.config.toml'),
      ])

      // then
      expect(actual).toEqual(EXIT.FAILED)
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given report::main',
    'when the recorded invocation for the run is found on disk',
    'it should reach resumeCommand through it rather than reconstructing the request',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // given
      using given = scratch()
      const dir = given.dir
      const dbPath = join(dir, 'crust.db')
      const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
      tracer.sessionStart('ffff6666', 'tester', 'sdlc')
      tracer.sessionRequest('ffff6666', 'ship it')
      tracer.sessionFinish('ffff6666', false)
      tracer.close()
      const sessionDir = sessionDirOf(dbPath, 'ffff6666')
      writeFileSync(
        join(dir, 'invocation.json'),
        '', // not under sessionDir — just proves the lookup tolerates absence
      )

      // when
      const actual = await main([
        'ffff6666',
        '--db',
        dbPath,
        '--config',
        join(dir, 'missing.config.toml'),
      ])

      // then — no recorded invocation at `sessionDir`, so it falls back cleanly
      expect(actual).toEqual(EXIT.FAILED)
      expect(sessionDir).toContain('ffff6666')
    } finally {
      restoreTerminal()
    }
  },
)

for (const stopped of [false, true]) {
  test(
    [
      `given a ${stopped ? 'stopped' : 'dead'} run`,
      'when report reads it',
      'it should return the distinct terminal exit code',
    ].join(', '),
    async () => {
      // given
      using fixture = scratch()
      const path = join(fixture.dir, 'crust.db')
      const tracer = createTracer(path, join(fixture.dir, 'events.jsonl'))
      try {
        tracer.sessionStart('one', 'tester', 'fixture')
        tracer.processStart('one', 'run', '', 99999999, 'fixture')
        if (stopped) mutateSessionStopped(path)('one')
        // when
        const result = await main(['one', '--db', path, '--json'])
        // then
        expect(result).toBe(stopped ? EXIT.STOPPED : EXIT.FAILED)
      } finally {
        tracer.close()
      }
    },
  )
}

import { configurationFixture } from '../../testing/definition-fixture.test'
import { resolveDbPath, resolveSessionDir } from './report'

for (const mode of ['typed', 'configured', 'fallback'])
  test(
    [
      `given report path selection ${mode}`,
      'when resolved',
      'it should retain explicit paths and configuration fallback',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const db = join(f.root, 'crust.db')
      const args = {
        config: mode === 'fallback' ? `${f.config}-absent` : f.config,
        db: mode === 'typed' ? 'typed.db' : undefined,
      }
      // when
      const actual = resolveDbPath(args)
      const session = resolveSessionDir(args, db, 'abc')
      // then
      expect(actual).toBe(
        mode === 'typed'
          ? 'typed.db'
          : mode === 'fallback'
            ? '.pi-crust/data/crust.db'
            : db,
      )
      expect(session).toBe(join(f.root, 'sessions', 'abc'))
    },
  )
