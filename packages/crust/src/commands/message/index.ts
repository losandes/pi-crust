import { readFileSync } from 'node:fs'
import {
  resolveRunDirectory,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import { z } from 'zod'
import { postToInbox } from '../../domains/agents'
import { loadConfig } from '../../domains/config'
import { readRunState, runHasLiveProcess } from '../../domains/trace'
import { engineerName, resolveLookupPaths } from '../../domains/workspace'
import { nowIso } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { fileArg, runIdArg, textArg } from '../_args/shared-args'
import { insertEngineerAction } from '../_data/insert-engineer-action'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'
import { resolveText } from '../_use-cases/resolve-text'

export const messageCommand = (
  deps: Readonly<{
    live: (dbPath: string, runId: string) => boolean
    engineer: () => string
  }>,
) => {
  const command: TRunnableCommand = defineCommand({
    name: 'message',
    group: 'steering a run',
    repository: true,
    usage: '<run-id> (<text> | --file <path>) [--kind steer|follow-up|abort]',
    summary:
      'say something to the agent working now — the text is for that agent, not for later activities',
    env: [],
    examples: ['crust message 9d67c31f "use the registry, not the map"'],
    args: defineArgs({
      runId: runIdArg,
      text: textArg,
      file: fileArg,
      kind: {
        kind: 'value',
        flag: '--kind',
        usage: '--kind steer|follow-up|abort',
        description: 'how to deliver the message',
        schema: z
          .enum(['steer', 'follow-up', 'abort'], {
            message: '--kind must be steer, follow-up or abort',
          })
          .default('steer'),
      },
    }),
    handler: (ports) => (args) =>
      Promise.resolve().then(() => {
        const cfg = loadConfig(resolveConfigPath(ports)(undefined))
        const { db: dbPath, dataDir } = resolveLookupPaths(
          cfg,
          ports.cwd,
          ports.env,
        )
        if (readRunState(dbPath, args.runId) === undefined) {
          ports.say(`no run ${args.runId} in ${dbPath}`)
          return 1
        }
        const text = resolveText({
          read: (path) => readFileSync(path, 'utf8'),
        })({ text: args.text, file: args.file })
        if (text.status === 'error')
          return reportUsage(ports, command)(text.error.messages)
        if (args.kind !== 'abort' && text.data === '')
          return reportUsage(
            ports,
            command,
          )(['message needs text — give it as words or with --file <path>'])
        if (!deps.live(dbPath, args.runId))
          return reportUsage(
            ports,
            command,
          )([
            `no agent of run ${args.runId} is working now, so a message would not be delivered — use \`crust resume ${args.runId} "<text>"\` to leave it for later activities`,
          ])
        const runDir = resolveRunDirectory({
          dbPath,
          sessionsDir: sessionsDirIn(dataDir),
        })(args.runId)
        const from = deps.engineer()
        postToInbox(
          runDir,
          args.kind === 'follow-up' ? 'follow_up' : args.kind,
          text.data,
          from,
        )
        insertEngineerAction({ dbPath })({
          runId: args.runId,
          kind: args.kind,
          text: text.data,
          from,
          at: nowIso(),
        })
        return 0
      }),
  })
  return command
}
export default messageCommand({
  live: runHasLiveProcess,
  engineer: engineerName,
})
