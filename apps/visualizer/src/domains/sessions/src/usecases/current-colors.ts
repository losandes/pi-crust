import type { Session } from '../typedefs/session'

export type TColorRequest = Readonly<{
  key: string
  workspace: string
  runId: string
}>

export type TColorSubject = Readonly<
  Pick<Session, 'run_id' | 'workspace' | 'repository_root' | 'workspace_root'>
>

export const currentColorOf = (
  colors: Readonly<Record<string, string>>,
  name: string,
): string | undefined => {
  const value = Object.hasOwn(colors, name) ? colors[name] : undefined
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

export const colorKeyOf = (session: TColorSubject): string => {
  if (session.repository_root?.trim())
    return `repository:${session.repository_root}`
  if (session.workspace_root?.trim()) return `tree:${session.workspace_root}`
  return `workspace:${session.workspace}`
}

export const colorRequestsOf = (
  sessions: readonly TColorSubject[],
): readonly TColorRequest[] => {
  const requests = sessions
    .filter((session) => session.workspace.trim() && session.run_id.trim())
    .map((session) => ({
      key: colorKeyOf(session),
      workspace: session.workspace,
      runId: session.run_id,
    }))
  return requests.filter(
    (request, index) =>
      requests.findIndex((candidate) => candidate.key === request.key) ===
      index,
  )
}
