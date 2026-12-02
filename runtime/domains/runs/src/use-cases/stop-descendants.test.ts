import { expect, test } from 'bun:test'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { safeParseSettlement } from '../../../../../lib/typedefs'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import {
  alive,
  processRows,
  waitFor,
} from '../../../../testing/stoppable-run-fixture.test'
import {
  resolveOsProcesses,
  type TOsProcess,
} from '../data/resolve-os-processes'
import {
  STOP_GRACE_MS,
  STOP_KILL_CONFIRM_MS,
  stopDescendants,
  stopTargets,
  survivorsOf,
} from './stop-descendants'

const row = (
  pid: number,
  ppid: number,
  pgid = pid,
  zombie = false,
): TOsProcess => ({ pid, ppid, pgid, zombie })

test(
  [
    'given a process tree with unrelated and cyclic rows',
    'when targets are selected',
    'it should include only descendants and their led groups',
  ].join(', '),
  () => {
    // given
    const rows = [
      row(1, 0),
      row(2, 1),
      row(3, 2, 2),
      row(4, 1, 1, true),
      row(5, 0),
      row(6, 7),
      row(7, 6),
    ]
    // when
    const targets = stopTargets(rows, 1)
    // then
    expect(targets).toEqual({ pids: [2, 3], groups: [2] })
    expect(
      survivorsOf([row(8, 0, 2), row(2, 0, 2, true), row(5, 0)], targets),
    ).toEqual([8])
  },
)

for (const mode of [
  'empty',
  'gone',
  'zombie',
  'kill',
  'survive',
  'newcomer',
] as const) {
  test(
    [
      `given descendants in mode ${mode}`,
      'when stopped with fake process listings',
      'it should respect grace, discover group newcomers and leave outsiders alone',
    ].join(', '),
    () => {
      // given
      const state = { time: 0, calls: 0 }
      const signals = new Map<string, number>()
      const base = [row(1, 0), row(2, 1), row(3, 2, 2), row(9, 0)]
      const list = () => {
        // biome-ignore lint/plugin/no-object-mutation: this fake OS listing advances a local snapshot cursor
        state.calls += 1
        if (mode === 'empty') return []
        if (state.calls === 1) return base
        if (mode === 'gone') return [row(9, 0)]
        if (mode === 'zombie') return [row(2, 1, 2, true)]
        if (mode === 'newcomer')
          return state.time >= STOP_GRACE_MS
            ? []
            : [row(8, 1, 2), row(10, 1, 10)]
        return mode === 'kill' && signals.has('SIGKILL:2') ? [] : base
      }
      // when
      const outcome = stopDescendants({
        list,
        kill: (pid, signal) => {
          signals.set(`${signal}:${pid}`, state.time)
        },
        sleep: (ms) => {
          // biome-ignore lint/plugin/no-object-mutation: the fake sleep advances a locally owned clock
          state.time += ms
        },
        now: () => state.time,
      })(1)
      // then
      expect(signals.has('SIGTERM:9')).toBe(false)
      expect(signals.has('SIGTERM:10')).toBe(false)
      if (mode === 'empty')
        expect(outcome).toEqual({ signalled: 0, killed: 0, survivors: [] })
      else {
        expect(signals.get('SIGTERM:-2')).toBe(0)
        expect(outcome.signalled).toBe(mode === 'newcomer' ? 3 : 2)
        if (mode === 'kill' || mode === 'survive') {
          expect(signals.get('SIGKILL:2')).toBeGreaterThanOrEqual(STOP_GRACE_MS)
          expect(outcome.killed).toBe(2)
        }
        if (mode === 'survive') {
          expect(outcome.survivors).toEqual([2, 3])
          expect(state.time).toBe(STOP_GRACE_MS + STOP_KILL_CONFIRM_MS)
        } else expect(outcome.survivors).toEqual([])
      }
    },
  )
}

test(
  [
    'given a child born during termination',
    'when grace expires',
    'it should TERM it once then KILL it without walking its new ppid',
  ].join(', '),
  () => {
    // given
    const state = { time: 0, listings: 0 }
    const terms: number[] = []
    const kills = new Set<number>()
    // when
    const result = stopDescendants({
      list: () => {
        // biome-ignore lint/plugin/no-object-mutation: the fake OS listing advances a locally owned snapshot cursor
        state.listings += 1
        return state.listings === 1
          ? [row(2, 1)]
          : kills.has(3)
            ? []
            : [row(3, 1, 2), row(4, 1, 4)]
      },
      kill: (pid, signal) => {
        // biome-ignore lint/plugin/no-array-mutation: the fake signal log records calls across successive process snapshots
        if (signal === 'SIGTERM') terms.push(pid)
        else kills.add(pid)
      },
      now: () => state.time,
      sleep: (ms) => {
        // biome-ignore lint/plugin/no-object-mutation: the fake sleep advances a locally owned clock
        state.time += ms
      },
    })(1)
    // then
    expect(terms).toEqual([-2, 2, 3])
    expect([...kills]).toEqual([-2, 3])
    expect(result).toEqual({ signalled: 2, killed: 1, survivors: [] })
  },
)

for (const phase of ['SIGTERM', 'SIGKILL'] as const) {
  test(
    [
      `given a transient empty process scan after ${phase}`,
      'when a new child remains in the target group',
      'it should discover and stop that child before returning',
    ].join(', '),
    () => {
      // given
      let time = 0
      let scans = 0
      let hidChild = false
      let childAlive = true
      const signals = new Map<string, number>()
      const list = () => {
        scans += 1
        if (scans === 1) return [row(2, 1)]
        if (phase === 'SIGKILL' && !signals.has('SIGKILL:2')) return [row(2, 1)]
        if (!hidChild) {
          hidChild = true
          return []
        }
        return childAlive ? [row(3, 1, 2), row(9, 1, 9)] : [row(9, 1, 9)]
      }
      // when
      const outcome = stopDescendants({
        list,
        kill: (pid, signal) => {
          signals.set(`${signal}:${pid}`, time)
          if (pid === 3 && signal === 'SIGKILL') childAlive = false
        },
        now: () => time,
        sleep: (ms) => {
          time += ms
        },
      })(1)
      // then
      expect(childAlive).toBe(false)
      expect(signals.has('SIGKILL:3')).toBe(true)
      expect(signals.has('SIGTERM:3')).toBe(phase === 'SIGTERM')
      expect(signals.has('SIGTERM:9')).toBe(false)
      expect(signals.has('SIGKILL:9')).toBe(false)
      expect(outcome).toEqual({
        signalled: phase === 'SIGTERM' ? 2 : 1,
        killed: phase === 'SIGTERM' ? 1 : 2,
        survivors: [],
      })
      expect(time).toBeLessThanOrEqual(STOP_GRACE_MS + STOP_KILL_CONFIRM_MS)
    },
  )
}

for (const { lateChild, missScan } of [
  { lateChild: false, missScan: false },
  { lateChild: true, missScan: false },
  { lateChild: true, missScan: true },
]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given a real detached child group with late child ${lateChild} and missed scan ${missScan}`,
      'when its root descendants are stopped',
      'it should end the group and preserve an unrelated process',
    ].join(', '),
    async () => {
      // given
      const rootDir = mkdtempSync(join(tmpdir(), 'crust-stop-group-'))
      const log = join(rootDir, 'pids')
      const script = lateChild
        ? `trap 'sleep 300 & echo $! >> "${log}"; exit 0' TERM; sleep 301 & echo $$ >> "${log}"; echo $! >> "${log}"; wait`
        : `trap '' TERM; sleep 301 & echo $$ >> "${log}"; echo $! >> "${log}"; wait`
      const root = spawn(
        process.execPath,
        [
          '-e',
          `const {spawn}=require('node:child_process'); spawn('sh',['-c',${JSON.stringify(script)}],{detached:true,stdio:'ignore'}); setInterval(()=>{},1000)`,
        ],
        { stdio: 'ignore' },
      )
      const unrelated = spawn('sleep', ['302'], {
        detached: true,
        stdio: 'ignore',
      })
      const pids = () =>
        existsSync(log)
          ? readFileSync(log, 'utf8').trim().split('\n').map(Number)
          : []
      try {
        await waitFor(
          () =>
            pids().length === 2 &&
            processRows().some(
              (row) => row.pid === pids()[0] && row.pgid === row.pid,
            ),
        )
        const list = resolveOsProcesses(spawnSync)
        let scans = 0
        // when
        const outcome = stopDescendants({
          list: () => {
            scans += 1
            return missScan && scans === 2 ? [] : list()
          },
          kill: (pid, signal) => {
            safeParseSettlement(() => process.kill(pid, signal))
          },
          now: Date.now,
          sleep: (ms) => {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
          },
        })(root.pid ?? 0)
        // then
        if (lateChild) {
          await waitFor(() => pids().length === 3)
          expect(pids()).toHaveLength(3)
        }
        expect(pids().every((pid) => !alive(pid))).toBe(true)
        expect(alive(unrelated.pid ?? 0)).toBe(true)
        expect(outcome.survivors).toEqual([])
        if (!lateChild) expect(outcome.killed).toBeGreaterThan(0)
      } finally {
        for (const pid of [root.pid, unrelated.pid, ...pids()])
          if (pid) safeParseSettlement(() => process.kill(pid, 'SIGKILL'))
        rmSync(rootDir, { recursive: true, force: true })
      }
    },
    30000,
  )
}
