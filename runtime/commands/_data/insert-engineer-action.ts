import { randomUUID } from 'node:crypto'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'

export const insertEngineerAction =
  ({ dbPath }: Readonly<{ dbPath: string }>) =>
  (
    entry: Readonly<{
      runId: string
      kind: 'steer' | 'follow-up' | 'abort'
      text: string
      from: string
      at: string
    }>,
  ): void => {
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
        `evt_message_${randomUUID()}`,
        entry.runId,
        'log',
        'engineer_action',
        JSON.stringify({
          action: 'message',
          kind: entry.kind,
          text: entry.text,
          activity: '',
          from: entry.from,
          at: entry.at,
        }),
        entry.at,
      ],
    )
    db.close()
  }
