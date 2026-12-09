import { setTimeout as sleep } from 'node:timers/promises'
import { completeLine, type TSuggestion } from './src/complete-line.ts'
import { createCatalogueReader } from './src/read-catalogue.ts'
import { readSkillFile } from './src/read-skill-file.ts'
import { runCrustList, type TRunCrustList } from './src/run-crust-list.ts'
import {
  submitRequest,
  type TCommandContext,
  type TPiMessaging,
} from './src/submit-request.ts'

export type TPi = TPiMessaging &
  Readonly<{
    registerCommand: (
      name: string,
      options: Readonly<{
        description: string
        getArgumentCompletions: (
          argumentPrefix: string,
        ) => Promise<readonly TSuggestion[]>
        handler: (args: string, ctx: TCommandContext) => Promise<void>
      }>,
    ) => void
  }>
export type TDeps = Readonly<{
  runCrustList: TRunCrustList
  cwd: () => string
  now: () => number
  sleep: (ms: number) => Promise<unknown>
  warn: (text: string) => unknown
  readSkillFile: typeof readSkillFile
}>
export const activateWith =
  (deps: TDeps) =>
  (pi: TPi): void => {
    const read = createCatalogueReader(deps)
    pi.registerCommand('crust', {
      description:
        'Drive pi-crust by crust command name or plain intent, through the pi-crust skill',
      getArgumentCompletions: async (line) =>
        completeLine(await read(deps.cwd()))(line),
      handler: submitRequest({ ...deps, pi }),
    })
  }
export default activateWith({
  runCrustList: runCrustList('crust'),
  readSkillFile,
  cwd: process.cwd,
  now: Date.now,
  sleep,
  warn: process.stderr.write.bind(process.stderr),
})
