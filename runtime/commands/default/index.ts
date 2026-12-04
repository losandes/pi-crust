import { writeLine } from '../../lib/terminal'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { renderCommandList } from '../_use-cases/render-command-list'

const command = defineCommand({
  ...({
    name: 'default',
    group: 'getting started',
    summary: 'list every crust recipe',
    examples: ['crust default'],
    env: [],
    repository: false,
  } as const),
  args: defineArgs({}),
  handler: (ports) => (_args) =>
    Promise.resolve(
      (() => {
        writeLine(renderCommandList(ports.commands))
        return 0
      })(),
    ),
})
export default command
