import type { TSettlement } from '@polyn/pi-crust-core/typedefs'

export type TWorkReference =
  | Readonly<{
      kind: 'github-issue'
      written: string
      repository: string
      number: number
    }>
  | Readonly<{ kind: 'document'; written: string; path: string }>
  | Readonly<{ kind: 'run'; written: string; runId: string }>
  | Readonly<{ kind: 'pi-session'; written: string; path: string }>

export type TSessionName = Readonly<{ form: 'id' | 'path'; value: string }>
export type TSessionSource = Readonly<{ session_id: string; sha256: string }>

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
  session: (absolutePath: string) => TSettlement<TSessionSource>
  exists: (absolutePath: string) => boolean
  write: (absolutePath: string, content: string) => TSettlement<void>
  remove: (absolutePath: string) => TSettlement<void>
  now: () => string
}>
