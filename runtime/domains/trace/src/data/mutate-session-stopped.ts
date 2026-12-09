import { openDatabase } from '@polyn/pi-crust-core/sqlite'

export const STOPPED_ACTIVITY_REASON =
  'the run was stopped while this activity run was open'
export const mutateSessionStopped =
  (dbPath: string) =>
  (runId: string): void => {
    const db = openDatabase(dbPath)
    try {
      db.run('PRAGMA busy_timeout=5000;')
      const at = new Date().toISOString()
      db.run('BEGIN IMMEDIATE')
      db.run(
        `update sessions as s
set status = 'stopped',
    ended_at = ?
where s.run_id = ?`,
        [at, runId],
      )
      db.run(
        `update processes as p
set ended_at = ?
where p.run_id = ?
  and p.ended_at is null`,
        [at, runId],
      )
      db.run(
        `update activity_runs as a
set status = 'fail',
    error = coalesce(a.error, ?),
    ended_at = coalesce(a.ended_at, ?)
where a.run_id = ?
  and a.status = 'running'`,
        [STOPPED_ACTIVITY_REASON, at, runId],
      )
      db.run('COMMIT')
    } finally {
      db.close()
    }
  }
