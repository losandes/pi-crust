import { asSingleStage } from '../../domains/planning'
import { runWorkflow } from '../../domains/runs'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { runArgSpec } from '../_args/run-args'
import { runRequest } from '../_use-cases/run-request'
export const operatorCommand = (
  deps: Readonly<{ runWorkflow: typeof runWorkflow }>,
) => {
  const command: TRunnableCommand = defineCommand({
    ...({
      name: 'operator',
      group: 'running work',
      summary: 'let it choose the chain and run it',
      examples: ['crust operator "the webhook drops retries"'],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({
      ...runArgSpec,
      models: { ...runArgSpec.models, hidden: true },
      activities: { ...runArgSpec.activities, hidden: true },
    }),
    handler: (ports) => (args) =>
      Promise.resolve(
        (() => {
          if (args.models !== undefined)
            return reportUsage(
              ports,
              command,
            )([
              '--model applies to `crust run` only — the operator chooses its activities as it goes, so which ones an override reaches cannot be known when the run starts',
            ])
          if (args.activities !== undefined && args.activities !== '')
            return reportUsage(
              ports,
              command,
            )([
              'operator and --activities are competing instructions: one asks the operator to choose the chain, the other names it. Pick one.\n  crust operator "<what you want>"                 # it chooses\n  crust run "<what you want>" --activities a,b     # you choose',
            ])
          const request = runRequest(ports)(args)
          if (request.status === 'error')
            return reportUsage(ports, command)(request.error.messages)
          return deps.runWorkflow(request.data, asSingleStage(['operator']))
        })(),
      ),
  })
  return command
}
export default operatorCommand({ runWorkflow })
