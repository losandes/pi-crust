import {
  errorMessage,
  safeParseSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { loadConfig } from '../../domains/config'
import { writeLine } from '../../lib/terminal'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand, type TRunnableCommand } from '../_args/command'
import { configArg } from '../_args/shared-args'
import {
  checkedCatalogueDocument,
  describeCatalogue,
  renderCatalogue,
} from '../_use-cases/catalogue'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'

const command: TRunnableCommand = defineCommand({
  ...({
    name: 'list',
    group: 'getting started',
    summary:
      'what this repository offers, read from its own configuration (the catalogue alone; help adds the recipes)',
    examples: ['crust list', 'crust list --json'],
    env: [],
    repository: false,
  } as const),
  args: defineArgs({
    config: configArg,
    json: {
      flag: '--json',
      usage: '--json',
      kind: 'switch',
      schema: z.boolean().default(false),
      description:
        "Print the catalogue as one JSON object, with each Lifecycle's Stages.",
    },
  }),
  handler: (ports) => (args) =>
    Promise.resolve(
      (() => {
        const loaded = safeParseSettlement(() =>
          loadConfig(resolveConfigPath(ports)(args.config), ports.env),
        )
        const result =
          loaded.status === 'error'
            ? loaded
            : checkedCatalogueDocument(loaded.data)
        if (result.status === 'error') {
          ports.warn(`crust list: ${errorMessage(result.error)}`)
          return 1
        }
        writeLine(
          args.json
            ? JSON.stringify(result.data, undefined, 2)
            : renderCatalogue(describeCatalogue(result.data)),
        )
        return 0
      })(),
    ),
})
export default command
