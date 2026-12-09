import { existsSync } from 'node:fs'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import {
  DECISION_LABELS,
  RUN_END_STATUSES,
  revisesSchema,
  type TRevises,
  type TRunEndStatus,
} from '../../../../lib/contracts'

export type TWaitDecision = Readonly<{
  decision: (typeof DECISION_LABELS)[number]
  from: string
  at: string
  text: string
  status?: TRunEndStatus | undefined
}>
export type TWait = Readonly<{
  kind: string
  activity: string
  detail: string
  revises: TRevises | undefined
  decisions: readonly TWaitDecision[]
}>
const rowSchema = z.object({ name: z.string(), payload_json: z.string() })
const payloadSchema = z.object({
  revises: z.unknown().optional(),
  kind: z.string().optional(),
  activity: z.string().optional(),
  stage: z.string().optional(),
  detail: z.string().optional(),
  label: z.string().default('note'),
  from: z.string().default(''),
  at: z.string().default(''),
  note: z.string().default(''),
  status: z.unknown().optional(),
})

export const resolveWaits = (
  dbPath: string,
  runId: string,
): readonly TWait[] => {
  if (!existsSync(dbPath)) return []
  const db = openDatabase(dbPath, { readonly: true })
  try {
    const rows = z.array(rowSchema).parse(
      db
        .query(`
      SELECT e.name,
        e.payload_json
      FROM events AS e
      WHERE e.run_id = ?
        AND e.name IN ('human_gate_open', 'developer_note')
      ORDER BY e.rowid
    `)
        .all(runId),
    )
    return rows.reduce<readonly TWait[]>((waits, row) => {
      const decoded = safeParseSettlement(() => JSON.parse(row.payload_json))
      if (decoded.status === 'error') return waits
      const parsed = payloadSchema.safeParse(decoded.data)
      if (!parsed.success) return waits
      const payload = parsed.data
      if (row.name === 'human_gate_open')
        return waits.concat({
          kind: payload.kind ?? '',
          activity: payload.activity ?? payload.stage ?? '',
          detail: payload.detail ?? '',
          revises: revisesSchema.safeParse(payload.revises).data,
          decisions: [],
        })
      const decision = z.enum(DECISION_LABELS).safeParse(payload.label)
      const wait = waits.at(-1)
      if (!decision.success || wait === undefined) return waits
      return [
        ...waits.slice(0, -1),
        {
          ...wait,
          decisions: [
            ...wait.decisions,
            {
              decision: decision.data,
              from: payload.from,
              at: payload.at,
              text: payload.note,
              status:
                decision.data === 'end'
                  ? z.enum(RUN_END_STATUSES).safeParse(payload.status).data
                  : undefined,
            },
          ],
        },
      ]
    }, [])
  } finally {
    db.close()
  }
}
