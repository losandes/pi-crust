import { loadConfig } from '../../domains/config'
import { asSingleStage } from '../../domains/planning'
import { runWorkflow } from '../../domains/runs'
import { repoRoot } from '../../domains/workspace'
import { newId } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { runArgSpec } from '../_args/run-args'
import { runRequest } from '../_use-cases/run-request'
import { findFollowUpCommand } from './find-follow-up-command'
export const triageCommand = (
  deps: Readonly<{ runWorkflow: typeof runWorkflow }>,
) => {
  const command: TRunnableCommand = defineCommand({
    ...({
      name: 'triage',
      group: 'running work',
      summary: 'recommend a lifecycle instead of running it',
      examples: ['crust triage "the webhook drops retries"'],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({
      ...runArgSpec,
      models: { ...runArgSpec.models, hidden: true },
    }),
    handler: (ports) => async (args) => {
      if (args.models !== undefined)
        return reportUsage(
          ports,
          command,
        )([
          '--model applies to `crust run` only — the triage chooses its activities as it goes, so which ones an override reaches cannot be known when the run starts',
        ])
      const resolved = runRequest(ports)(args)
      if (resolved.status === 'error')
        return reportUsage(ports, command)(resolved.error.messages)
      const request = resolved.data
      const runId = request.runId ?? newId(8)
      const code = await deps.runWorkflow(
        { ...request, runId },
        asSingleStage(['triage']),
      )
      const next = findFollowUpCommand({
        repoRoot: repoRoot(),
        env: ports.env,
      })(loadConfig(request.config), runId, request.prompt)
      if (next !== undefined) {
        ports.say('')
        ports.say(next)
      }
      return code
    },
  })
  return command
}
export default triageCommand({ runWorkflow })
