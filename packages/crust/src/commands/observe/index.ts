import { z } from 'zod'
import {
  observe,
  observeDeps,
  type TObserveDeps,
} from '../../domains/observation'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
export const observeCommand = (
  deps: Readonly<Omit<TObserveDeps, 'env' | 'exit'>>,
) => {
  const command = defineCommand({
    ...({
      name: 'observe',
      group: 'reading the trace',
      summary:
        'boot the trace UI with merged TOML ports and polling interval (4601, api on 4600 by default)',
      examples: [
        'crust observe',
        'crust observe --host',
        'crust observe --host 127.0.0.1 --strictPort',
      ],
      env: [
        {
          name: 'CRUST_REDACT_PATHS',
          detail:
            'false shows full filesystem paths; any other value, or none, hides them',
        },
      ],
      repository: false,
    } as const),
    args: defineArgs({
      host: {
        kind: 'value',
        flag: '--host',
        valueOptional: true,
        usage: '--host [<address>]',
        description:
          'listen on every interface, or the one given, so another machine can watch',
        schema: z.string().optional(),
      },
      open: {
        kind: 'switch',
        flag: '--open',
        usage: '--open',
        description:
          'open the app in a browser once it is listening; from a clone only',
        schema: z.boolean().default(false),
      },
      strictPort: {
        kind: 'switch',
        flag: '--strictPort',
        usage: '--strictPort',
        description:
          'fail rather than pick a different port; an installed pi-crust always does',
        schema: z.boolean().default(false),
      },
    }),
    handler: (ports) => (args) =>
      Promise.resolve(
        (() => {
          const argv = [
            ...(args.host === undefined
              ? []
              : args.host === ''
                ? ['--host']
                : ['--host', args.host]),
            ...(args.open ? ['--open'] : []),
            ...(args.strictPort ? ['--strictPort'] : []),
          ]
          return new Promise<number>((resolve) => {
            const code = observe({ ...deps, env: ports.env, exit: resolve })(
              argv,
            )
            if (code !== 0) resolve(code)
          })
        })(),
      ),
  })
  return command
}
export default observeCommand(observeDeps)
