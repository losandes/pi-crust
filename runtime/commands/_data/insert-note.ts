import { randomUUID } from 'node:crypto'
import { openDatabase } from '../../../lib/sqlite'
import { STEERING_EVENT, type TSteeringLabel } from '../../lib/contracts'
export const insertNote =
  ({ dbPath }: Readonly<{ dbPath: string }>) =>
  ({
    runId,
    at,
    filePath,
    note,
    from,
    label,
  }: Readonly<{
    runId: string
    at: string
    filePath: string
    note: string
    from: string
    label: TSteeringLabel
  }>): void => {
    const db = openDatabase(dbPath)
    db.run('PRAGMA busy_timeout=5000;')
    db.run(
      `INSERT INTO events (
        event_id,
        run_id,
        type,
        name,
        payload_json,
        started_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        `evt_note_${randomUUID()}`,
        runId,
        'log',
        STEERING_EVENT,
        JSON.stringify({ label, note, from, at, recorded: filePath }),
        at,
      ],
    )
    db.close()
  }
