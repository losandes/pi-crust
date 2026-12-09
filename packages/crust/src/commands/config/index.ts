import {
  errorMessage,
  safeParseSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { configProvenance, loadConfigWithNotes } from '../../domains/config'
import { paint, writeLine } from '../../lib/terminal'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { configArg } from '../_args/shared-args'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'

const formatted = (value: unknown): string =>
  value === undefined
    ? '(not set)'
    : Array.isArray(value)
      ? `[${value.join(', ')}]`
      : String(value)
const command = defineCommand({
  ...({
    name: 'config',
    group: 'getting started',
    summary:
      'effective TOML settings, entry models and prompt directories, with their layer and file sources',
    examples: ['crust config', 'crust config --json'],
    env: [],
    repository: false,
  } as const),
  args: defineArgs({
    config: configArg,
    json: {
      kind: 'switch',
      flag: '--json',
      usage: '--json',
      description: 'Print settings as one JSON array with their sources.',
      schema: z.boolean().default(false),
    },
  }),
  handler: (ports) => (args) =>
    Promise.resolve(
      (() => {
        const path = resolveConfigPath(ports)(args.config)
        const result = safeParseSettlement(() => {
          for (const note of loadConfigWithNotes(path).warnings)
            ports.warn(`pi-crust: ${note}`)
          return configProvenance(path)
        })
        if (result.status === 'error') {
          if (args.json) ports.warn(errorMessage(result.error))
          else writeLine(paint(errorMessage(result.error), 'red'))
          return 1
        }
        if (args.json) {
          writeLine(JSON.stringify(result.data, undefined, 2))
          return 0
        }
        const width = Math.max(...result.data.map((entry) => entry.key.length))
        result.data.forEach((entry) => {
          writeLine(
            `${entry.key.padEnd(width)}  ${paint(formatted(entry.value), 'bold')}  ${paint(`— ${entry.source}`, 'dim')}`,
          )
        })
        return 0
      })(),
    ),
})
export default command
