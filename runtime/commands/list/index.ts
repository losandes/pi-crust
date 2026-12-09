import {
  errorMessage,
  safeParseSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { writeLine } from '../../lib/terminal'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { configArg } from '../_args/shared-args'
import { catalogueOf, renderCatalogue } from '../_use-cases/catalogue'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'

const command: TRunnableCommand = defineCommand({
  ...({
    name: 'list',
    group: 'getting started',
    summary:
      'what this repository offers, read from its own configuration (the catalogue alone; help adds the recipes)',
    examples: ['crust list'],
    env: [],
    repository: false,
  } as const),
  args: defineArgs({ config: configArg }),
  handler: (ports) => (args) =>
    Promise.resolve(
      (() => {
        const result = safeParseSettlement(() =>
          renderCatalogue(catalogueOf(resolveConfigPath(ports)(args.config))),
        )
        if (result.status === 'error') {
          return reportUsage(ports, command)([errorMessage(result.error)])
        }
        writeLine(result.data)
        return 0
      })(),
    ),
})
export default command
