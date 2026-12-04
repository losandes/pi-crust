import { packageProgram } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { configArg } from '../_args/shared-args'
import { runProgram } from '../_data/run-program'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'
export const demoCommand = (deps: Readonly<{ run: typeof runProgram }>) => {
  const command = defineCommand({
    ...({
      name: 'demo',
      group: 'getting started',
      summary: 'start here: two cheap read-only runs, end to end',
      examples: ['crust demo'],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({ config: configArg }),
    handler: (ports) => (args) =>
      Promise.resolve(
        (() => {
          const config = resolveConfigPath(ports)(args.config)
          const run = (prompt: string, activity: string) =>
            deps.run({
              script: packageProgram('runtime/cli.ts'),
              args: [
                'run',
                '--config',
                config,
                prompt,
                '--activities',
                activity,
              ],
              cwd: ports.cwd,
              env: ports.env,
            })
          ports.say('1/2  scout: read-only recon')
          const first = run(
            'list the top-level directories in this repo and what each is for. change nothing.',
            'scout',
          )
          if (first !== 0) return first
          ports.say(
            '\n2/2  identify: the outcome and how success is recognised',
          )
          const second = run(
            'state the outcome a newcomer to this repo would want from it, and how they would know they had it',
            'identify',
          )
          if (second !== 0) return second
          ports.say(
            '\nboth done. now run:  crust sessions    (or: crust observe)',
          )
          return 0
        })(),
      ),
  })
  return command
}
export default demoCommand({ run: runProgram })
