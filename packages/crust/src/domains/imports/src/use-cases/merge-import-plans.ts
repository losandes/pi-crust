import { join } from 'node:path'
import { fail, succeed, type TSettlement } from '@polyn/pi-crust-core/typedefs'
import {
  importedDocumentSchema,
  type TImportOutput,
  type TImportSource,
} from '../../../../lib/contracts'
import type { TRunSource } from '../typedefs/work-source'
import {
  NOTES,
  recordedFile,
  SESSION_NOTE,
  type TImportPlan,
} from './plan-import'
import { IMPORTED_UNATTRIBUTED_FILE } from './split-handoff-sections'

export type TPlannedSource =
  | Readonly<{ kind: 'text'; source: TImportSource; plan: TImportPlan }>
  | Readonly<{ kind: 'run'; source: TImportSource; run: TRunSource }>
  | Readonly<{ kind: 'session'; source: TImportSource }>
export type TMergedImport = Readonly<{
  writes: readonly Readonly<{ path: string; content: string }>[]
  seeds: readonly string[]
  record: TImportOutput
}>

export const mergeImportPlans = (
  input: Readonly<{
    planned: readonly TPlannedSource[]
    repoRoot: string
    handoffDir: string
    exists: (path: string) => boolean
  }>,
): TSettlement<TMergedImport, Error> => {
  const unattributed = join(input.handoffDir, IMPORTED_UNATTRIBUTED_FILE)
  const creations = input.planned.flatMap((item) =>
    (item.kind === 'text'
      ? item.plan.writes.map((write) => write.path)
      : item.kind === 'run'
        ? item.run.files
            .map((file) => join(input.handoffDir, file))
            .filter((file) => !input.exists(file))
        : []
    )
      .filter((path) => path !== unattributed)
      .map((path) => ({ path, source: item.source })),
  )
  const collision = creations.find((item, index) =>
    creations.slice(0, index).some((before) => before.path === item.path),
  )
  if (collision !== undefined) {
    const first = creations.find((item) => item.path === collision.path)
    return fail(
      new Error(
        `${first?.source.written} and ${collision.source.written} would both write ${collision.path} — imports never overwrite, so nothing was written`,
      ),
    )
  }
  const textPlans = input.planned.flatMap((item) =>
    item.kind === 'text' ? [item.plan] : [],
  )
  const unattributedWrites = textPlans.flatMap((plan) =>
    plan.writes.filter((write) => write.path === unattributed),
  )
  const present =
    input.exists(unattributed) ||
    input.planned.some(
      (item) =>
        item.kind === 'run' &&
        item.run.files.includes(IMPORTED_UNATTRIBUTED_FILE),
    )
  const writes = [
    ...textPlans.flatMap((plan) =>
      plan.writes.filter((write) => write.path !== unattributed),
    ),
    ...(!present && unattributedWrites.length > 0
      ? [
          {
            path: unattributed,
            content: unattributedWrites
              .map((write) => write.content)
              .join('\n'),
          },
        ]
      : []),
  ]
  const allDocuments = input.planned.flatMap((item) =>
    item.kind === 'text'
      ? (item.plan.record?.documents ?? [])
      : item.kind === 'run'
        ? item.run.files.map((file) =>
            importedDocumentSchema.parse({
              activity: '',
              document: recordedFile(input, file),
              status: input.exists(join(input.handoffDir, file))
                ? 'present'
                : 'imported',
              address: `${item.run.run_id}:${file}`,
              source: item.run.run_id,
              versions: [],
              appended: [],
            }),
          )
        : [],
  )
  const documents = allDocuments.filter(
    (document, index) =>
      document.status !== 'present' ||
      !allDocuments
        .slice(0, index)
        .some((other) => other.document === document.document),
  )
  const comments = textPlans.flatMap((plan) => plan.record?.comments ?? [])
  const material = textPlans.flatMap((plan) => plan.record?.unattributed ?? [])
  const unattributedStatus = present
    ? 'present'
    : unattributedWrites.length > 0
      ? 'imported'
      : 'none'
  return succeed({
    writes,
    seeds: input.planned.flatMap((item) =>
      item.kind === 'run' ? [item.run.run_id] : [],
    ),
    record: {
      status: 'success',
      sources: input.planned.map((item) => item.source),
      documents,
      comments,
      unattributed: material,
      unattributed_status: unattributedStatus,
      artifacts: [
        ...new Set([
          ...documents.map((document) => document.document),
          ...(unattributedStatus === 'none'
            ? []
            : [recordedFile(input, IMPORTED_UNATTRIBUTED_FILE)]),
        ]),
      ],
      summary: `Imported work from ${input.planned.map((item) => item.source.written).join(', ')}: ${documents.filter((document) => document.status === 'imported').length} imported documents, ${documents.filter((document) => document.status === 'present').length} present documents, ${comments.length} comments and ${material.length} unattributed blocks.`,
      notes_for_next_agent: input.planned.some(
        (item) => item.kind === 'session',
      )
        ? `${NOTES} ${SESSION_NOTE}`
        : NOTES,
    },
  })
}
