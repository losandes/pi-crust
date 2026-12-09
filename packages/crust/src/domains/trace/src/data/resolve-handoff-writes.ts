import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { fileExists } from '../../../../lib/system'

export type THandoffWrite = Readonly<{
  activityRunId: string
  run: string
  kind: string
  owner: string
  written: readonly string[]
  undone: readonly string[]
}>

const STATEMENT = `SELECT
  e.activity_run_id,
  e.type,
  a.name,
  a.kind,
  a.owner,
  e.payload_json
FROM events AS e
  INNER JOIN activity_runs AS a
    ON a.activity_run_id = e.activity_run_id
WHERE e.run_id = ?
  AND e.type IN ('artifacts', 'consult')
ORDER BY e.rowid`

const textSchema = z
  .string()
  .nullable()
  .transform((value) => value ?? '')
const rowSchema = z.object({
  activity_run_id: z.string(),
  type: z.enum(['artifacts', 'consult']),
  name: textSchema,
  kind: textSchema,
  owner: textSchema,
  payload_json: textSchema,
})
const payloadSchema = z.record(z.string(), z.unknown())
const paths = (value: unknown): readonly string[] => {
  const parsed = z.array(z.unknown()).safeParse(value)
  return parsed.success
    ? parsed.data.filter((one): one is string => typeof one === 'string')
    : []
}

const readWrite = (value: unknown): readonly THandoffWrite[] => {
  const row = rowSchema.parse(value)
  const json = safeParseSettlement(() => JSON.parse(row.payload_json))
  if (json.status === 'error') return []
  const payload = payloadSchema.safeParse(json.data)
  if (!payload.success) return []
  const written =
    row.type === 'artifacts'
      ? [...paths(payload.data.created), ...paths(payload.data.modified)]
      : paths(payload.data.amended)
  const undone = row.type === 'artifacts' ? paths(payload.data.restored) : []
  return written.length === 0 && undone.length === 0
    ? []
    : [
        {
          activityRunId: row.activity_run_id,
          run: row.name,
          kind: row.kind,
          owner: row.owner,
          written,
          undone,
        },
      ]
}

export const resolveHandoffWrites =
  (dbPath: string) =>
  (runId: string): TSettlement<readonly THandoffWrite[]> => {
    if (!fileExists(dbPath))
      return {
        status: 'error',
        error: new Error(`no trace database at ${dbPath}`),
      }
    return safeParseSettlement(() => {
      const db = openDatabase(dbPath, { readonly: true })
      try {
        db.run('PRAGMA busy_timeout=5000;')
        return db.query(STATEMENT).all(runId).flatMap(readWrite)
      } finally {
        db.close()
      }
    })
  }
