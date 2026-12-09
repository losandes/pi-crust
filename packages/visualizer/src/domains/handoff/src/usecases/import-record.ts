import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { Envelope } from '../typedefs/handoff'

export type TImportedDocument = Readonly<{
  document: string
  status: 'imported' | 'present'
  versions: readonly Readonly<{
    address: string
    postedAt: string
    used: boolean
  }>[]
  appended: readonly string[]
}>
export type TImportedSource = Readonly<{
  kind: 'github-issue' | 'document' | 'run' | 'pi-session'
  written: string
  address: string
  readAt: string
  number: number
  sha256: string
  runId: string
  sessionId: string
  forkedSessionId: string
  forkedActivity: string
  documents: readonly TImportedDocument[]
}>
export type TImportRecord = Readonly<{
  sources: readonly TImportedSource[]
  files: readonly string[]
}>
const sourceSchema = z.object({
  kind: z.enum(['github-issue', 'document', 'run', 'pi-session']),
  written: z.string().default(''),
  address: z.string().default(''),
  read_at: z.string().default(''),
  number: z.number().default(0),
  sha256: z.string().default(''),
  run_id: z.string().default(''),
  session_id: z.string().default(''),
  forked_session_id: z.string().default(''),
  forked_activity: z.string().default(''),
})
const recordSchema = z.object({
  sources: z.array(z.unknown()),
  documents: z
    .array(
      z.object({
        source: z.string().default(''),
        document: z.string(),
        status: z.enum(['imported', 'present']),
        versions: z
          .array(
            z.object({
              address: z.string(),
              posted_at: z.string(),
              used: z.boolean(),
            }),
          )
          .default([]),
        appended: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  artifacts: z.array(z.string()).default([]),
  unattributed_status: z.string().default('none'),
})

export const importRecordOf = (
  envelopes: readonly Envelope[],
): TImportRecord | undefined => {
  const envelope = envelopes.findLast(
    (item) => item.valid === 1 && item.output_type === 'ImportOutput',
  )
  if (envelope === undefined) return undefined
  const json = safeParseSettlement((): unknown =>
    JSON.parse(envelope.payload_json ?? ''),
  )
  if (json.status === 'error') return undefined
  const parsed = recordSchema.safeParse(json.data)
  if (!parsed.success) return undefined
  const record = parsed.data
  return {
    sources: record.sources.flatMap((value): readonly TImportedSource[] => {
      const source = sourceSchema.safeParse(value)
      if (!source.success) return []
      const item = source.data
      return [
        {
          kind: item.kind,
          written: item.written,
          address: item.address,
          readAt: item.read_at,
          number: item.number,
          sha256: item.sha256,
          runId: item.run_id,
          sessionId: item.session_id,
          forkedSessionId: item.forked_session_id,
          forkedActivity: item.forked_activity,
          documents: record.documents
            .filter((document) => document.source === item.address)
            .map((document) => ({
              document: document.document,
              status: document.status,
              versions: document.versions.map((version) => ({
                address: version.address,
                postedAt: version.posted_at,
                used: version.used,
              })),
              appended: document.appended,
            })),
        },
      ]
    }),
    files: [
      ...new Set([
        ...record.documents
          .filter((document) => document.status === 'imported')
          .map((document) => document.document),
        ...(record.unattributed_status === 'imported'
          ? record.artifacts.filter(
              (file) => file.split('/').at(-1) === 'imported-unattributed.md',
            )
          : []),
      ]),
    ],
  }
}
