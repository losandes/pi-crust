import type { TSettlement } from '../../../../../lib/typedefs'

export type TWorkReference =
  | Readonly<{
      kind: 'github-issue'
      written: string
      repository: string
      number: number
    }>
  | Readonly<{ kind: 'document'; written: string; path: string }>
  | Readonly<{ kind: 'run'; written: string; runId: string }>

export type TRunSource = Readonly<{
  run_id: string
  files: readonly string[]
  carried: readonly string[]
}>

export type TIssueComment = Readonly<{
  author: string
  association: string
  address: string
  posted_at: string
  edited_at: string
  body: string
}>
export type TIssueSource = Readonly<{
  address: string
  posted_at: string
  updated_at: string
  body: string
  pull_request: boolean
  comments: readonly TIssueComment[]
}>
export type TDocumentSource = Readonly<{
  text: string
  sha256: string
  head: string
  differs_from_head: boolean
}>
export type TImportPorts = Readonly<{
  run: (runId: string) => TSettlement<TRunSource>
  seedRun: (runId: string) => TSettlement<void>
  repository: (cwd: string) => TSettlement<string>
  issue: (
    repository: string,
    number: number,
    cwd: string,
  ) => TSettlement<TIssueSource>
  document: (absolutePath: string) => TSettlement<TDocumentSource>
  exists: (absolutePath: string) => boolean
  write: (absolutePath: string, content: string) => TSettlement<void>
  remove: (absolutePath: string) => TSettlement<void>
  now: () => string
}>
