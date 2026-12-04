import { errorMessage } from '../../../lib/typedefs'
import { decideRunWith, type TResume, type TVerb } from '../../domains/runs'
import { dbPathFromEnv } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import {
  configArg,
  dbArg,
  detachArg,
  fileArg,
  noteArg,
  runIdArg,
} from '../_args/shared-args'
import { resolveConfigPath } from './resolve-config-path'

const META = {
  approve: {
    name: 'approve',
    group: 'steering a run',
    summary: 'continue a run that is waiting for you',
    examples: ['crust approve 9d67c31f'],
    env: [],
    repository: true,
  } as const,
  reject: {
    name: 'reject',
    group: 'steering a run',
    summary: 'send it back with a correction',
    examples: ['crust reject 9d67c31f --note "use the registry, not the map"'],
    env: [],
    repository: true,
  } as const,
  answer: {
    name: 'answer',
    group: 'steering a run',
    summary: 'answer the questions it could not',
    examples: ['crust answer 9d67c31f --file a.md'],
    env: [],
    repository: true,
  } as const,
}
export const decisionCommand =
  (verb: TVerb) => (deps: Readonly<{ resume: TResume }>) => {
    const command: TRunnableCommand = defineCommand({
      ...META[verb],
      args: defineArgs({
        runId: runIdArg,
        note: { ...noteArg, description: 'what to change' },
        file: {
          ...fileArg,
          description: 'a file of answers instead of a flag value',
        },
        db: dbArg,
        config: configArg,
        detach: detachArg,
      }),
      handler: (ports) => (args) =>
        decideRunWith(deps)({
          ...args,
          verb,
          note: args.note ?? '',
          file: args.file ?? '',
          db: args.db ?? dbPathFromEnv(ports.env),
          config: resolveConfigPath(ports)(args.config),
        }).catch((error) => reportUsage(ports, command)([errorMessage(error)])),
    })
    return command
  }
