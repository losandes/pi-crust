import { errorMessage, safeParseSettlement } from '../../../lib/typedefs'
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
    examples: ['crust config'],
    env: [],
    repository: false,
  } as const),
  args: defineArgs({ config: configArg }),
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
          writeLine(paint(errorMessage(result.error), 'red'))
          return 1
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
