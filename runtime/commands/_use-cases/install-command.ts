import { z } from 'zod'
import { install } from '../../domains/setup'
import type { TEnv } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import type { askText } from '../_data/ask'

const META = {
  init: {
    name: 'init',
    group: 'getting started',
    summary: 'set pi-crust up in this repository',
    examples: ['crust init', 'crust init --yes', 'crust init --refresh'],
    env: [
      {
        name: 'CRUST_SKIP_MACHINE_CONFIG',
        detail:
          'true or 1 leaves the machine level alone and asks nothing; false, 0 or unset allows setup; any other value stops crust init',
      },
      {
        name: 'CRUST_MACHINE_CONFIG',
        detail:
          'the machine configuration directory first setup uses instead of asking for one',
      },
    ],
    repository: false,
  } as const,
  update: {
    name: 'update',
    group: 'housekeeping',
    summary:
      'repeat repository setup: add a missing pi-crust.toml, bring .env.pi-crust.example up to date, clear obsolete stamped runtime paths',
    examples: ['crust update'],
    env: [],
    repository: true,
  } as const,
}
const initArgs = {
  yes: {
    kind: 'switch',
    flag: '--yes',
    usage: '--yes',
    description:
      'first machine-level setup takes the defaults without asking: $HOME/.pi-crust, or the directory CRUST_MACHINE_CONFIG names, with the examples copied; required when no terminal is attached',
    schema: z.boolean().default(false),
  },
  refresh: {
    kind: 'switch',
    flag: '--refresh',
    usage: '--refresh',
    description:
      'accepted for compatibility and changes nothing: every setup brings .env.pi-crust.example up to date and none replaces pi-crust.toml',
    schema: z.boolean().default(false),
  },
  force: {
    kind: 'switch',
    flag: '--force',
    usage: '--force',
    description: 'deprecated alias of --refresh',
    schema: z.boolean().default(false),
  },
} as const
export const installCommand =
  (kind: 'init' | 'update') =>
  (
    deps: Readonly<{
      templates: string
      ask: typeof askText
      home: (env: TEnv) => string
      interactive: () => boolean
    }>,
  ) =>
    defineCommand({
      ...META[kind],
      args: defineArgs(kind === 'update' ? {} : initArgs),
      handler: (ports) => (args) =>
        install({
          root: ports.cwd,
          env: ports.env,
          templates: deps.templates,
          ask: deps.ask,
          home: deps.home(ports.env),
          interactive: deps.interactive(),
          write: (text) => ports.say(text.replace(/\n$/, '')),
          warn: (text) => ports.warn(text.replace(/\n$/, '')),
        })(
          kind === 'update'
            ? ['--refresh', '--update']
            : [
                ...('yes' in args && args.yes ? ['--yes'] : []),
                ...('refresh' in args && args.refresh ? ['--refresh'] : []),
                ...('force' in args && args.force ? ['--force'] : []),
              ],
        ),
    })
