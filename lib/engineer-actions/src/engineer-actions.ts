import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  safeParseSettlement,
  settledOr,
  type TSettlement,
} from '../../typedefs'

export const ENGINEER_ACTION_EVENT = 'engineer_action'
export const ENGINEER_ACTION_FILENAME = 'engineer-action.json'
export const ENGINEER_ACTION_KINDS = [
  'approve',
  'reject',
  'answer',
  'end',
  'resume',
  'amend',
  'message',
] as const
export type TEngineerActionKind = (typeof ENGINEER_ACTION_KINDS)[number]
export const pendingEngineerActionSchema = z.object({
  action: z.enum(ENGINEER_ACTION_KINDS),
  text: z.string(),
  activity: z.string(),
  at: z.string().datetime(),
})
export type TPendingEngineerAction = Readonly<
  z.infer<typeof pendingEngineerActionSchema>
>

export const writePendingEngineerAction =
  (sessionDir: string) =>
  (pending: TPendingEngineerAction): TSettlement<string> =>
    safeParseSettlement(() => {
      const action = pendingEngineerActionSchema.parse(pending)
      mkdirSync(sessionDir, { recursive: true })
      const path = join(sessionDir, ENGINEER_ACTION_FILENAME)
      writeFileSync(path, `${JSON.stringify(action)}\n`)
      return path
    })

export const takePendingEngineerAction = (
  sessionDir: string,
  remove: (path: string) => void = (path) => rmSync(path),
): TPendingEngineerAction | undefined => {
  const path = join(sessionDir, ENGINEER_ACTION_FILENAME)
  if (!existsSync(path)) return undefined
  const pending = settledOr(
    safeParseSettlement(() =>
      pendingEngineerActionSchema.parse(JSON.parse(readFileSync(path, 'utf8'))),
    ),
    undefined,
  )
  // A failed removal must not lose the action; freshness guards a retained copy.
  safeParseSettlement(() => remove(path))
  return pending
}

export const freshEngineerAction = (
  pending: TPendingEngineerAction | undefined,
  recorded: Readonly<{
    stoppedAt: string | undefined
    actions: readonly Readonly<Record<string, unknown>>[]
  }>,
): TPendingEngineerAction | undefined => {
  if (pending === undefined) return undefined
  const stopped = Date.parse(recorded.stoppedAt ?? '')
  return Date.parse(pending.at) < stopped ||
    recorded.actions.some(
      (action) => action.action === pending.action && action.at === pending.at,
    )
    ? undefined
    : pending
}
