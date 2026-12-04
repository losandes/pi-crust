import { openDatabase } from '../../../lib/sqlite'
export const insertNote =
  ({ dbPath }: Readonly<{ dbPath: string }>) =>
  ({
    runId,
    at,
    filePath,
    note,
    from,
  }: Readonly<{
    runId: string
    at: string
    filePath: string
    note: string
    from: string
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
        `evt_note_${Date.now()}`,
        runId,
        'log',
        'developer_note',
        JSON.stringify({ note, from, at, recorded: filePath }),
        at,
      ],
    )
    db.close()
  }
