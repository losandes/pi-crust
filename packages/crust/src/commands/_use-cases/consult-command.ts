import { readFileSync } from 'node:fs'
import type { TConsultMode } from '../../domains/handoff'
import { consultActivity, type TConsultPorts } from '../../domains/runs'
import { engineerName } from '../../domains/workspace'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { activityArg, fileArg, runIdArg, textArg } from '../_args/shared-args'
import { processNote } from './process-note'
import { resolveText } from './resolve-text'

const META = {
  ask: {
    name: 'ask',
    group: 'steering a run',
    summary:
      'ask a finished activity a question — the text is the question; it still remembers the conversation',
    usage: '<run-id> <activity> (<text> | --file <path>)',
    examples: [
      'crust ask 9d67c31f design "why did you choose a registry table?"',
    ],
    env: [],
    repository: true,
  } as const,
  amend: {
    name: 'amend',
    group: 'steering a run',
    summary:
      'have a finished activity revise its own work — the text is the revision to make, not a standing instruction; later activities are not rerun',
    usage: '<run-id> <activity> (<text> | --file <path>)',
    examples: ['crust amend 9d67c31f design "shorten section 3"'],
    env: [],
    repository: true,
  } as const,
}
export const consultCommand =
  (mode: TConsultMode) =>
  (deps: Readonly<{ invoke: TConsultPorts['invoke'] }>) => {
    const command: TRunnableCommand = defineCommand({
      ...META[mode],
      args: defineArgs({
        runId: runIdArg,
        activity: activityArg,
        text: textArg,
        file: fileArg,
      }),
      handler: (ports) => async (args) => {
        const text = resolveText({
          read: (path) => readFileSync(path, 'utf8'),
        })({ text: args.text, file: args.file })
        if (text.status === 'error')
          return reportUsage(ports, command)(text.error.messages)
        if (text.data === '')
          return reportUsage(
            ports,
            command,
          )([`${mode} needs text — give it as words or with --file <path>`])
        return await consultActivity({
          ...deps,
          env: ports.env,
          cwd: ports.cwd,
          say: ports.say,
          ...(mode === 'amend'
            ? {
                accepted: ({ runId, runDir, dbPath }) => {
                  processNote({ dbPath, from: engineerName(), say: ports.say })(
                    { runId, runDir, label: 'amend', note: text.data },
                  )
                },
              }
            : {}),
        })({
          runId: args.runId,
          activity: args.activity,
          question: text.data,
          mode,
        })
      },
    })
    return command
  }
