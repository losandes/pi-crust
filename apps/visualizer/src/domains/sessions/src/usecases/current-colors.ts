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
  const seen = new Set<string>()
  return sessions.flatMap((session) => {
    if (!(session.workspace.trim() && session.run_id.trim())) return []
    const key = colorKeyOf(session)
    if (seen.has(key)) return []
    seen.add(key)
    return [{ key, workspace: session.workspace, runId: session.run_id }]
  })
}
