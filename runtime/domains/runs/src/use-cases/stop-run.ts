import { spawnSync } from 'node:child_process'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import {
  EXIT,
  RUN_STOPPED_EVENT,
  type TRun,
  type TStopCause,
} from '../../../../lib/contracts'
import { inboxSince } from '../../../agents'
import { mutateSessionStopped } from '../../../trace'
import { resolveOsProcesses } from '../data/resolve-os-processes'
import { stopDescendants, type TStopOutcome } from './stop-descendants'

export const ABORT_POLL_MS = 500
export const exitCodeFor = (cause: TStopCause['cause']): number =>
  cause === 'abort' ? EXIT.STOPPED : cause === 'SIGTERM' ? 143 : 130
export const stopRun =
  (
    ports: Readonly<{
      pid: number
      stop: (rootPid: number) => TStopOutcome
      markStopped: (dbPath: string, runId: string) => void
    }>,
  ) =>
  (
    run: Readonly<Pick<TRun, 'runId' | 'tracer' | 'console'>>,
    cause: TStopCause,
  ): number => {
    const outcome = ports.stop(ports.pid)
    safeParseSettlement(() =>
      run.tracer.event({
        run_id: run.runId,
        type: 'log',
        name: RUN_STOPPED_EVENT,
        payload: { ...cause, ...outcome },
      }),
    )
    if (cause.cause === 'abort')
      safeParseSettlement(() =>
        run.tracer.event({
          run_id: run.runId,
          type: 'log',
          name: 'engineer_action',
          payload: {
            action: 'abort',
            text: '',
            activity: '',
            from: cause.from,
            at: cause.at,
          },
          started_at: cause.at,
        }),
      )
    safeParseSettlement(() =>
      run.console.note(
        cause.cause === 'abort'
          ? `stopped: abort requested by ${cause.from}`
          : `stopped: ${cause.cause}`,
      ),
    )
    // Release the original writer before the final connection closes, preserving WAL sidecars for readers after process exit.
    safeParseSettlement(() => run.tracer.close())
    safeParseSettlement(() => ports.markStopped(run.tracer.dbPath, run.runId))
    return exitCodeFor(cause.cause)
  }

export type TGuardPorts = Readonly<{
  onSignal: (signal: 'SIGTERM' | 'SIGINT', listener: () => void) => void
  every: (ms: number, tick: () => void) => void
  inboxSince: typeof inboxSince
  stop: (
    run: Readonly<Pick<TRun, 'runId' | 'tracer' | 'console'>>,
    cause: TStopCause,
  ) => number
  exit: (code: number) => void
  now: () => string
}>
export const guardRun =
  (ports: TGuardPorts) =>
  (
    run: Readonly<Pick<TRun, 'runId' | 'sessionDir' | 'tracer' | 'console'>>,
  ): void => {
    // Signal callbacks and interval ticks share this cursor and one-shot latch.
    let consumed = ports.inboxSince(run.sessionDir, 0).consumed
    let stopping = false
    const stop = (cause: TStopCause) => {
      if (stopping) return
      stopping = true
      ports.exit(ports.stop(run, cause))
    }
    for (const signal of ['SIGTERM', 'SIGINT'] as const)
      ports.onSignal(signal, () =>
        stop({ cause: signal, from: '', at: ports.now() }),
      )
    ports.every(ABORT_POLL_MS, () => {
      if (stopping) return
      const batch = ports.inboxSince(run.sessionDir, consumed)
      consumed = batch.consumed
      const abort = batch.messages.find((entry) => entry.kind === 'abort')
      if (abort)
        stop({ cause: 'abort', from: abort.from, at: abort.at || ports.now() })
    })
  }
export const liveRunStopPorts = {
  pid: process.pid,
  stop: stopDescendants({
    list: resolveOsProcesses(spawnSync),
    kill: (pid, signal) => {
      // biome-ignore lint/plugin/no-intermediate-try-catch: signalling owns the expected ESRCH race with a process exiting between snapshots
      try {
        process.kill(pid, signal)
      } catch (error) {
        if (!z.object({ code: z.literal('ESRCH') }).safeParse(error).success)
          throw error
      }
    },
    sleep: (ms) => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
    },
    now: Date.now,
  }),
  markStopped: (path: string, id: string) => mutateSessionStopped(path)(id),
}
export const liveGuardPorts: TGuardPorts = {
  onSignal: (signal, listener) => {
    process.on(signal, listener)
  },
  every: (ms, tick) => {
    setInterval(tick, ms).unref()
  },
  inboxSince,
  stop: stopRun(liveRunStopPorts),
  exit: (code) => {
    process.exit(code)
  },
  now: () => new Date().toISOString(),
}
