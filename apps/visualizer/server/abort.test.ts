import { expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import {
  abortRun,
  liveAbortPorts,
  recordAbortNotEffective,
  STOP_BOUND_MS,
  type TAbortPorts,
} from './abort'
import { PiCrustDb } from './db'
import { fixtureDbPath, insertSession } from './trace-db-fixture.test'

for (const mode of [
  'ended',
  'dead',
  'unknown',
  'stopped',
  'raced',
  'timeout',
  'stopped-alive',
  'post-refused',
] as const) {
  test(
    [
      `given abort mode ${mode}`,
      'when an operator requests abort',
      'it should return a verified verdict and record every ineffective request first',
    ].join(', '),
    async () => {
      // given
      const clock = { time: 0, reads: 0 }
      const calls = new Set<string>()
      const ports: TAbortPorts = {
        state: () => {
          // biome-ignore lint/plugin/no-object-mutation: fake polling ports coordinate successive reads through a local cursor
          clock.reads += 1
          if (clock.reads === 1)
            return {
              status: mode === 'ended' ? 'waiting' : 'running',
              liveness:
                mode === 'dead'
                  ? 'dead'
                  : mode === 'unknown'
                    ? 'unknown'
                    : 'alive',
            }
          return {
            status:
              mode === 'raced'
                ? 'success'
                : mode === 'stopped' || mode === 'stopped-alive'
                  ? 'stopped'
                  : 'running',
            liveness: mode === 'stopped' ? 'dead' : 'alive',
          }
        },
        post: () => {
          calls.add('post')
          return Promise.resolve({
            ok: mode !== 'post-refused',
            output: 'command refused',
          })
        },
        record: (_id, entry) => {
          expect(entry.at).toBe(new Date(0).toISOString())
          expect(entry.from).toBe('tester')
          calls.add(entry.reason)
        },
        sleep: (ms) => {
          // biome-ignore lint/plugin/no-object-mutation: advance the locally owned fake clock between polls without a wall-clock wait
          clock.time += ms
          return Promise.resolve()
        },
        now: () => clock.time,
      }
      // when
      const verdict = await abortRun(ports)('one', 'tester')
      // then
      expect(verdict.outcome).toBe(
        mode === 'stopped' ? 'stopped' : 'not_effective',
      )
      expect(calls.has('post')).toBe(
        !['ended', 'dead', 'unknown'].includes(mode),
      )
      if (verdict.outcome === 'not_effective') {
        expect(calls.has(verdict.reason)).toBe(true)
        expect(verdict.reason).toContain(
          mode === 'ended'
            ? 'not running'
            : mode === 'dead'
              ? 'process is gone'
              : mode === 'unknown'
                ? 'no live process'
                : mode === 'post-refused'
                  ? 'command refused'
                  : mode === 'raced'
                    ? 'ended on its own'
                    : '5 seconds',
        )
      }
      expect(clock.time).toBeLessThanOrEqual(STOP_BOUND_MS)
    },
  )
}

test(
  [
    'given a disposable trace',
    'when an ineffective abort is recorded',
    'it should persist the operator, reason, event id and time',
  ].join(', '),
  async () => {
    // given
    const path = fixtureDbPath()
    insertSession(path, { run_id: 'one', status: 'fail' })
    const db = new PiCrustDb(path)
    try {
      const entry = {
        from: 'tester',
        at: '2026-12-02',
        reason: 'already ended',
      }
      // when
      recordAbortNotEffective(path)('one', entry)
      const reader = openDatabase(path, { readonly: true })
      try {
        const row = reader
          .query<
            {
              event_id: string
              name: string
              payload_json: string
              started_at: string
            },
            []
          >('select event_id, name, payload_json, started_at from events')
          .get()
        // then
        expect(row?.event_id).toMatch(/^evt_abort_[0-9a-f]{16}$/)
        expect(row?.name).toBe('abort_not_effective')
        expect(row?.started_at).toBe(entry.at)
        expect(JSON.parse(row?.payload_json ?? '{}')).toEqual(entry)
        const ports = liveAbortPorts(db, () => false)
        expect(ports.state('missing')).toEqual({
          status: '',
          liveness: 'unknown',
        })
        expect(ports.now()).toBeGreaterThan(0)
        await ports.sleep(1)
      } finally {
        reader.close()
      }
    } finally {
      db.close()
      rmSync(dirname(path), { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a running session and a disposable command installation',
    'when the live abort port posts for that run',
    'it should invoke the abort command in the recorded working directory',
  ].join(', '),
  async () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-abort-port-'))
    const home = join(root, 'installation')
    const receipt = join(root, 'receipt.json')
    const path = fixtureDbPath()
    mkdirSync(join(home, 'runtime'), { recursive: true })
    writeFileSync(
      join(home, 'runtime/cli.ts'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }))`,
    )
    insertSession(path, {
      run_id: 'one',
      status: 'running',
      workspace_root: root,
    })
    const db = new PiCrustDb(path)
    try {
      // when
      const ports = liveAbortPorts(db, () => true, {
        ...process.env,
        CRUST_HOME: home,
      })
      const posted = await ports.post('one', 'tester')

      // then
      expect(posted.ok).toBe(true)
      expect(JSON.parse(readFileSync(receipt, 'utf8'))).toEqual({
        args: ['message', 'one', '--kind', 'abort'],
        cwd: realpathSync(root),
      })
    } finally {
      db.close()
      rmSync(dirname(path), { recursive: true, force: true })
      rmSync(root, { recursive: true, force: true })
    }
  },
)
