import { runWorkflow } from '../../domains/runs'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { runArgSpec } from '../_args/run-args'
import { runPlanned, runRequest } from '../_use-cases/run-request'
export const runCommand = (
  deps: Readonly<{ runWorkflow: typeof runWorkflow }>,
) => {
  const command = defineCommand({
    ...({
      name: 'run',
      group: 'running work',
      summary: 'run a Lifecycle, or any chain of Activities',
      examples: [
        'crust run "add a /health endpoint" --lifecycle ship',
        'crust run "add a /health endpoint" --activities plan,build,outcome-review+code-review',
        'crust run "the original request" --lifecycle ship --run-id 9d67c31f --resume',
        'crust run "..." --lifecycle ship --handoff specs/{session_id}',
        'crust run "..." --lifecycle ship -m build=openai/gpt-6.1-sol@high,code-review=@xhigh',
      ],
      env: [
        {
          name: 'CRUST_TRUST_LEVEL',
          detail: 'default for --trust-level when the flag is absent',
        },
      ],
      repository: true,
    } as const),
    args: defineArgs(runArgSpec),
    handler: (ports) => (args) =>
      Promise.resolve(
        (() => {
          return runPlanned({
            runWorkflow: deps.runWorkflow,
            warn: ports.warn,
          })(runRequest(ports)(args))
        })(),
      ),
  })
  return command
}
export default runCommand({ runWorkflow })
