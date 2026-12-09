import { relative, resolve } from 'node:path'
import { safeParseSettlement, settledOr } from '@polyn/pi-crust-core/typedefs'
import type {
  TActivityConfig,
  TPlannerConfig,
  TUpstream,
} from '../../../../lib/contracts'
import {
  activitySuccession,
  IMPORT_NAME,
  importOutput,
} from '../../../../lib/contracts'
import { handoffDocument } from '../../../policy'
import type { THandoffWrite } from '../../../trace'

export type TSupersedingHandoffsPorts = Readonly<{
  exists: (absolutePath: string) => boolean
}>

const standingWrites = (
  recorded: readonly THandoffWrite[],
  file: string,
): readonly THandoffWrite[] => {
  const cancelled = new Set(
    recorded.flatMap((entry, index) =>
      entry.undone.includes(file)
        ? [
            recorded
              .slice(0, index)
              .findLastIndex(
                (one) =>
                  one.activityRunId === entry.activityRunId &&
                  one.written.includes(file),
              ),
          ]
        : [],
    ),
  )
  return recorded.filter(
    (entry, index) => entry.written.includes(file) && !cancelled.has(index),
  )
}

export const listSupersedingHandoffs =
  (ports: TSupersedingHandoffsPorts) =>
  (
    given: Readonly<{
      activities: readonly TActivityConfig[]
      planners: readonly Readonly<Pick<TPlannerConfig, 'name' | 'writes'>>[]
      recorded: readonly THandoffWrite[]
      history: readonly TUpstream[]
      except: string
      repoRoot: string
      handoffDir: string
    }>,
  ): string =>
    settledOr(
      safeParseSettlement(() => {
        const declarers = [...given.activities, ...given.planners].map(
          (entry) => ({
            name: entry.name,
            document: handoffDocument(
              entry.writes ?? [],
              given.repoRoot,
              given.handoffDir,
            ),
          }),
        )
        const imported = importOutput.schema.safeParse(
          given.history.find((one) => one.activity === IMPORT_NAME)?.envelope,
        )
        const documents = [
          ...new Set(
            declarers.flatMap((one) =>
              one.document === undefined ? [] : [one.document],
            ),
          ),
        ]
        const listed = documents.flatMap((document) => {
          const declares = declarers.filter((one) => one.document === document)
          const file = relative(
            resolve(given.handoffDir),
            resolve(given.repoRoot, document),
          )
          const writers = standingWrites(given.recorded, file).flatMap(
            (entry) => {
              if (entry.kind === 'agent')
                return declares.some((one) => one.name === entry.owner)
                  ? [entry.owner]
                  : []
              if (entry.run !== IMPORT_NAME || !imported.success) return []
              const item = imported.data.documents.find(
                (one) =>
                  one.status === 'imported' &&
                  one.document === document &&
                  one.activity.length > 0,
              )
              return item ? [item.activity] : []
            },
          )
          const writer =
            writers.at(-1) ??
            given.activities.find(
              (one) =>
                declares.some((declarer) => declarer.name === one.name) &&
                activitySuccession(given.activities, one.name) === 'supersedes',
            )?.name
          const index = given.activities.findIndex((one) => one.name === writer)
          return writer !== undefined &&
            index >= 0 &&
            writer !== given.except &&
            activitySuccession(given.activities, writer) === 'supersedes' &&
            ports.exists(resolve(given.repoRoot, document))
            ? [{ index, line: `- ${writer}: ${document}` }]
            : []
        })
        const lines = listed
          .toSorted((left, right) => left.index - right.index)
          .map((one) => one.line)
        return lines.length > 0 ? lines.join('\n') : '(none)'
      }),
      '(none)',
    )
