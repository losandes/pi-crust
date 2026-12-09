import { randomBytes } from 'node:crypto'
import {
  pidAlive,
  runLiveness,
  type TRunLiveness,
} from '@polyn/pi-crust-core/run-liveness'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import type { PiCrustDb } from './db'
import { NO_WORKING_TREE, runCrust, runWorkingTree, sessionDir } from './writes'

export const STOP_BOUND_MS = 5000
export const ABORT_VERDICT_POLL_MS = 100
export const ABORT_NOT_EFFECTIVE_EVENT = 'abort_not_effective'
export type TAbortVerdict =
  | Readonly<{ outcome: 'stopped'; run_id: string; requested_at: string }>
  | Readonly<{
      outcome: 'not_effective'
      run_id: string
      requested_at: string
      reason: string
    }>
export type TAbortPorts = Readonly<{
  state: (runId: string) => Readonly<{ status: string; liveness: TRunLiveness }>
  post: (
    runId: string,
    from: string,
  ) => Promise<Readonly<{ ok: boolean; output: string }>>
  record: (
    runId: string,
    entry: Readonly<{ from: string; at: string; reason: string }>,
  ) => void
  sleep: (ms: number) => Promise<void>
  now: () => number
}>
export const abortRun =
  (ports: TAbortPorts) =>
  async (runId: string, from: string): Promise<TAbortVerdict> => {
    const requestedAt = new Date(ports.now()).toISOString()
    const ineffective = (reason: string): TAbortVerdict => {
      ports.record(runId, { from, at: requestedAt, reason })
      return {
        outcome: 'not_effective',
        run_id: runId,
        requested_at: requestedAt,
        reason,
      }
    }
    const initial = ports.state(runId)
    if (initial.status !== 'running')
      return ineffective(
        `the run is not running — its status is ${initial.status}`,
      )
    if (initial.liveness === 'dead')
      return ineffective(
        "the run's process is gone — it died without closing its record",
      )
    if (initial.liveness === 'unknown')
      return ineffective('no live process is recorded for this run')
    const posted = await ports.post(runId, from)
    if (!posted.ok) return ineffective(posted.output)
    const deadline = ports.now() + STOP_BOUND_MS
    while (ports.now() < deadline) {
      await ports.sleep(ABORT_VERDICT_POLL_MS)
      const state = ports.state(runId)
      if (state.status === 'stopped' && state.liveness !== 'alive')
        return { outcome: 'stopped', run_id: runId, requested_at: requestedAt }
      if (state.status !== 'running' && state.status !== 'stopped')
        return ineffective(
          `the run ended on its own before the abort was read — its status is ${state.status}`,
        )
    }
    return ineffective(
      'the run was alive and had not stopped 5 seconds after the abort was requested',
    )
  }
export const recordAbortNotEffective =
  (dbPath: string) =>
  (
    runId: string,
    entry: Readonly<{ from: string; at: string; reason: string }>,
  ): void => {
    const db = openDatabase(dbPath)
    try {
      db.run('PRAGMA busy_timeout=5000;')
      db.run(
        `insert into events (
  event_id,
  run_id,
  type,
  name,
  payload_json,
  started_at
) values (?, ?, ?, ?, ?, ?)`,
        [
          `evt_abort_${randomBytes(8).toString('hex')}`,
          runId,
          'log',
          ABORT_NOT_EFFECTIVE_EVENT,
          JSON.stringify(entry),
          entry.at,
        ],
      )
    } finally {
      db.close()
    }
  }
export const liveAbortPorts = (
  db: Readonly<Pick<PiCrustDb, 'path' | 'session' | 'runProcesses'>>,
  alive: (pid: number) => boolean = pidAlive((pid) => process.kill(pid, 0)),
  env: Readonly<Record<string, string | undefined>> = process.env,
): TAbortPorts => ({
  state: (runId) => ({
    status: db.session(runId)?.status ?? '',
    liveness: runLiveness(alive)(db.runProcesses([runId]).get(runId) ?? []),
  }),
  post: async (runId, _from) => {
    const cwd = runWorkingTree(
      db.session(runId)?.workspace_root ?? undefined,
      sessionDir(db.path, runId),
    )
    return cwd === undefined
      ? { ok: false, output: NO_WORKING_TREE(runId) }
      : await runCrust(db.path, cwd, ['message', runId, '--kind', 'abort'], env)
  },
  record: recordAbortNotEffective(db.path),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
})
