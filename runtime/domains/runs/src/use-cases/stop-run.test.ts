import { expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { safeParseSettlement } from '../../../../../lib/typedefs'
import type { TStopCause } from '../../../../lib/contracts'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import {
  processRows,
  waitFor,
} from '../../../../testing/stoppable-run-fixture.test'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../../../testing/terminal-capture'
import { createTracer, mutateSessionStopped } from '../../../trace'
import { readTrace } from '../../../trace/src/data/trace-reader'
import { createConsole } from './report-to-console'
import {
  ABORT_POLL_MS,
  exitCodeFor,
  guardRun,
  liveGuardPorts,
  liveRunStopPorts,
  stopRun,
} from './stop-run'

for (const cause of ['abort', 'SIGTERM', 'SIGINT'] as const) {
  test(
    [
      `given a ${cause} stop`,
      'when the synchronous stop sequence runs',
      'it should close the trace after its last event and return the right exit code',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-stop-run-'))
      const path = join(root, 'crust.db')
      const tracer = createTracer(path, join(root, 'events.jsonl'))
      const run = {
        runId: 'one',
        tracer,
        console: createConsole(tracer, 'one'),
      }
      silenceTerminal()
      try {
        tracer.sessionStart(run.runId, 'tester', 'fixture')
        const at = new Date().toISOString()
        // when
        const code = stopRun({
          pid: 42,
          stop: () => ({ signalled: 2, killed: 1, survivors: [] }),
          markStopped: (db, id) => mutateSessionStopped(db)(id),
        })(run, { cause, from: cause === 'abort' ? 'tester' : '', at })
        const rows = readTrace(path, 'one')
        // then
        expect(code).toBe(
          cause === 'abort' ? 5 : cause === 'SIGTERM' ? 143 : 130,
        )
        expect(rows?.session.status).toBe('stopped')
        expect(
          rows?.events.filter((row) => row.name === 'run_stopped'),
        ).toHaveLength(1)
        expect(
          JSON.parse(
            rows?.events.find((row) => row.name === 'run_stopped')
              ?.payload_json ?? '{}',
          ),
        ).toEqual({
          cause,
          from: cause === 'abort' ? 'tester' : '',
          at,
          signalled: 2,
          killed: 1,
          survivors: [],
        })
        expect(
          rows?.events.filter((row) => row.name === 'engineer_action'),
        ).toHaveLength(cause === 'abort' ? 1 : 0)
        expect(Date.parse(rows?.session.ended_at ?? '')).toBeGreaterThanOrEqual(
          Date.parse(rows?.events.at(-1)?.started_at ?? ''),
        )
        expect(terminalOutput()).toContain(
          cause === 'abort'
            ? 'stopped: abort requested by tester'
            : `stopped: ${cause}`,
        )
      } finally {
        safeParseSettlement(() => tracer.close())
        restoreTerminal()
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given trace writes that throw',
    'when stopped',
    'it should still attempt the final record and return its exit code',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-stop-throw-'))
    const tracer = createTracer(
      join(root, 'crust.db'),
      join(root, 'events.jsonl'),
    )
    const broken = {
      ...tracer,
      event: () => {
        throw new Error('write failed')
      },
    }
    const marked = new Set<string>()
    silenceTerminal()
    try {
      // when
      const code = stopRun({
        pid: 1,
        stop: () => ({ signalled: 0, killed: 0, survivors: [] }),
        markStopped: (_path, id) => {
          marked.add(id)
          throw new Error('closed')
        },
      })(
        { runId: 'one', tracer: broken, console: createConsole(broken, 'one') },
        { cause: 'abort', from: '', at: 'now' },
      )
      // then
      expect(code).toBe(5)
      expect(marked.has('one')).toBe(true)
    } finally {
      safeParseSettlement(() => tracer.close())
      restoreTerminal()
      rmSync(root, { recursive: true, force: true })
    }
  },
)

for (const trigger of ['abort', 'SIGTERM', 'SIGINT'] as const) {
  test(
    [
      `given a guard receiving ${trigger}`,
      'when messages and signals arrive',
      'it should ignore old aborts and other messages and stop only once',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-guard-'))
      const tracer = createTracer(
        join(root, 'crust.db'),
        join(root, 'events.jsonl'),
      )
      const run = {
        runId: 'one',
        sessionDir: root,
        tracer,
        console: createConsole(tracer, 'one'),
      }
      const listeners = new Map<string, () => void>()
      const ticks = new Set<() => void>()
      const causes = new Set<TStopCause>()
      const exits = new Set<number>()
      const state = { batch: 0 }
      try {
        const guard = guardRun({
          onSignal: (signal, listener) => {
            listeners.set(signal, listener)
          },
          every: (ms, tick) => {
            expect(ms).toBe(ABORT_POLL_MS)
            ticks.add(tick)
          },
          inboxSince: (_dir, cursor) => {
            // biome-ignore lint/plugin/no-object-mutation: the fake inbox advances a locally owned batch cursor across guard ticks
            state.batch += 1
            if (state.batch === 1)
              return {
                consumed: 1,
                messages: [
                  { kind: 'abort', message: '', from: 'old', at: 'old' },
                ],
              }
            expect(cursor).toBe(state.batch === 2 ? 1 : 3)
            return state.batch === 2
              ? {
                  consumed: 3,
                  messages: [
                    { kind: 'steer', message: 'steer', from: 'tester', at: '' },
                    {
                      kind: 'follow_up',
                      message: 'follow',
                      from: 'tester',
                      at: '',
                    },
                  ],
                }
              : {
                  consumed: 5,
                  messages: [
                    { kind: 'abort', message: '', from: 'new', at: '' },
                    { kind: 'abort', message: '', from: 'later', at: '' },
                  ],
                }
          },
          stop: (_run, cause) => {
            causes.add(cause)
            return exitCodeFor(cause.cause)
          },
          exit: (code) => {
            exits.add(code)
          },
          now: () => 'now',
        })
        // when
        guard(run)
        for (const tick of ticks) tick()
        expect(causes.size).toBe(0)
        if (trigger === 'abort') {
          for (const tick of ticks) tick()
        } else listeners.get(trigger)?.()
        for (const tick of ticks) tick()
        listeners.get('SIGTERM')?.()
        // then
        expect([...causes]).toEqual([
          { cause: trigger, from: trigger === 'abort' ? 'new' : '', at: 'now' },
        ])
        expect([...exits]).toEqual([exitCodeFor(trigger)])
        expect(liveGuardPorts.now()).toMatch(/^\d{4}-/)
      } finally {
        tracer.close()
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given the live stop adapters and a disposable root',
    'when only those adapters are exercised',
    'it should terminate its child without invoking the test runner stop sequence',
  ].join(', '),
  async () => {
    // given
    const root = spawn(
      process.execPath,
      [
        '-e',
        "require('node:child_process').spawn('sh',['-c',\"trap '' TERM; sleep 300\"],{detached:true,stdio:'ignore'});setInterval(()=>{},1000)",
      ],
      { stdio: 'ignore' },
    )
    const dir = mkdtempSync(join(tmpdir(), 'crust-live-stop-'))
    const path = join(dir, 'crust.db')
    const tracer = createTracer(path, join(dir, 'events.jsonl'))
    const listener = () => undefined
    try {
      tracer.sessionStart('one', 'tester', 'fixture')
      liveGuardPorts.onSignal('SIGTERM', listener)
      await waitFor(() => processRows().some((row) => row.ppid === root.pid))
      await new Promise((resolve) => setTimeout(resolve, 100))
      // when
      const outcome = liveRunStopPorts.stop(root.pid ?? 0)
      liveRunStopPorts.markStopped(path, 'one')
      // then
      expect(outcome.survivors).toEqual([])
      expect(outcome.killed).toBeGreaterThan(0)
      expect(readTrace(path, 'one')?.session.status).toBe('stopped')
    } finally {
      process.removeListener('SIGTERM', listener)
      if (root.pid)
        safeParseSettlement(() => process.kill(root.pid ?? 0, 'SIGKILL'))
      tracer.close()
      rmSync(dir, { recursive: true, force: true })
    }
  },
  30000,
)
