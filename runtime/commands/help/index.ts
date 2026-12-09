import {
  errorMessage,
  safeParseSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { writeLine } from '../../lib/terminal'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { configArg } from '../_args/shared-args'
import { catalogueOf } from '../_use-cases/catalogue'
import { renderCommandList } from '../_use-cases/render-command-list'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'
import { renderHelp } from './render-help'

const command: TRunnableCommand = defineCommand({
  ...({
    name: 'help',
    group: 'getting started',
    summary: 'every recipe, every flag, and what this repo can run',
    examples: ['crust help', 'crust help run'],
    env: [],
    repository: false,
  } as const),
  args: defineArgs({
    topic: {
      kind: 'positional',
      usage: '<command>',
      description: 'narrow the output to one recipe’s entry',
      schema: z.string().optional(),
    },
    commands: {
      kind: 'switch',
      flag: '--commands',
      usage: '--commands',
      description:
        "only each command's name and summary, which is what a bare crust prints",
      schema: z.boolean().default(false),
    },
    version: {
      kind: 'switch',
      flag: '--version',
      usage: '--version',
      description: 'show the version command entry',
      schema: z.boolean().default(false),
    },
    config: configArg,
  }),
  handler: (ports) => (args) =>
    Promise.resolve(
      (() => {
        if (args.commands) {
          writeLine(renderCommandList(ports.commands))
          return 0
        }
        const name = args.version ? '--version' : args.topic
        const topic = ports.commands.find((command) => command.name === name)
        if (name !== undefined && topic === undefined) {
          return reportUsage(
            ports,
            command,
          )([
            `no such recipe "${name}".\n  documented recipes: ${ports.commands.map((command) => command.name).join(', ')}`,
          ])
        }
        const catalogue =
          topic === undefined
            ? safeParseSettlement(() =>
                catalogueOf(resolveConfigPath(ports)(args.config)),
              )
            : undefined
        writeLine(
          renderHelp({
            commands: ports.commands,
            topic,
            catalogue: catalogue?.status === 'ok' ? catalogue.data : undefined,
            catalogueNote:
              catalogue?.status === 'error'
                ? errorMessage(catalogue.error)
                : undefined,
          }),
        )
        return 0
      })(),
    ),
})
export default command
