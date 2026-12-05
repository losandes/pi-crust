import { fail, succeed, type TSettlement } from '../../../../../lib/typedefs'
import type { TWorkReference } from '../typedefs/work-source'

const FORMS =
  'Accepted forms: #<number> or a GitHub issue URL; a path ending in .md; the eight-character id of an earlier run.'

export const classifyImportSource =
  (ports: Readonly<{ runExists: (runId: string) => boolean }>) =>
  (value: string): TSettlement<TWorkReference, Error> => {
    const number = /^#(\d+)$/.exec(value) ?? undefined
    const url =
      /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)(#[^\s]*)?$/.exec(
        value,
      ) ?? undefined
    if (number !== undefined || url !== undefined)
      return succeed({
        kind: 'github-issue',
        written: value,
        repository: url === undefined ? '' : `${url[1]}/${url[2]}`,
        number: Number(number?.[1] ?? url?.[3]),
      })
    if (/\.md$/i.test(value) && !value.includes('://'))
      return succeed({ kind: 'document', written: value, path: value })
    if (/^[0-9a-f]{8}$/.test(value))
      return ports.runExists(value)
        ? succeed({ kind: 'run', written: value, runId: value })
        : fail(new Error(`--import ${value}: no run has that id. ${FORMS}`))
    if (
      /\.jsonl$/i.test(value) ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        value,
      )
    )
      return fail(
        new Error(`--import ${value}: session import is not available yet.`),
      )
    return fail(
      new Error(
        `--import ${value}: not a source this command can import. ${FORMS}`,
      ),
    )
  }
