import { composeSkillMessage } from './compose-skill-message.ts'
import type { readSkillFile } from './read-skill-file.ts'

export const SKILL_COMMAND = 'skill:pi-crust'
export const TURN_START_WAIT_MS = 5000
export const SKILL_NOT_LOADED =
  'The pi-crust skill is not loaded in this session, so /crust did not send your request. Enable the pi-crust skill for this session, then enter the request again.'
export const SKILL_UNREADABLE =
  'The pi-crust skill file could not be read, so /crust did not send your request. Run /reload, then enter the request again.'
export type TCommandContext = Readonly<{
  hasUI: boolean
  mode: string
  isIdle: () => boolean
  waitForIdle: () => Promise<void>
  ui: Readonly<{ notify: (message: string, type: 'warning') => void }>
}>
export type TPiMessaging = Readonly<{
  getCommands: () => readonly Readonly<{
    name: string
    source: string
    sourceInfo: Readonly<{ path: string }>
  }>[]
  sendUserMessage: (
    content: string,
    options: Readonly<{ deliverAs: 'steer' }>,
  ) => void
}>
export const submitRequest =
  (
    deps: Readonly<{
      pi: TPiMessaging
      readSkillFile: typeof readSkillFile
      now: () => number
      sleep: (ms: number) => Promise<unknown>
      warn: (text: string) => unknown
    }>,
  ) =>
  async (args: string, ctx: TCommandContext): Promise<void> => {
    const skill = deps.pi
      .getCommands()
      .find((entry) => entry.source === 'skill' && entry.name === SKILL_COMMAND)
    const file = skill ? deps.readSkillFile(skill.sourceInfo.path) : undefined
    if (!skill || file?.status !== 'ok') {
      const message = skill ? SKILL_UNREADABLE : SKILL_NOT_LOADED
      if (ctx.hasUI) ctx.ui.notify(message, 'warning')
      else deps.warn(`${message}\n`)
      return
    }
    deps.pi.sendUserMessage(
      composeSkillMessage({ path: skill.sourceInfo.path, fileText: file.data })(
        args,
      ),
      {
        deliverAs: 'steer',
      },
    )
    if (ctx.mode !== 'print' && ctx.mode !== 'json') return
    const start = deps.now()
    while (ctx.isIdle() && deps.now() - start < TURN_START_WAIT_MS)
      await deps.sleep(10)
    if (!ctx.isIdle()) await ctx.waitForIdle()
  }
