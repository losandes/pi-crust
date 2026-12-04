import { errorMessage, safeParseSettlement } from '../../../lib/typedefs'
import { loadConfigWithNotes } from '../../domains/config'
import { plannedActivities } from '../../domains/planning'
import {
  type runWorkflow,
  type TWorkflowArgs,
  workflowArgs,
} from '../../domains/runs'
import { EXIT } from '../../lib/contracts'
import type { TCommandPorts } from '../_args/command'
import type { TRunArgs } from '../_args/run-args'
import { resolveConfigPath } from './resolve-config-path'
import { resolvePrompt } from './resolve-prompt'
export const runRequest =
  (ports: Readonly<Pick<TCommandPorts, 'env' | 'repositoryRoot'>>) =>
  (args: Readonly<TRunArgs>): TWorkflowArgs =>
    workflowArgs(
      {
        prompt: args.prompt,
        config: resolveConfigPath(ports)(args.config),
        runId: args.runId,
        base: args.scope ?? args.base,
        resume: args.resume,
        activities: args.activities,
        lifecycle: args.lifecycle,
        models: args.models,
        approveAfter: args.approveAfter,
        commit: args.commit,
        stream: args.stream,
        trustLevel: args.trustLevel,
        handoff: args.handoff,
        name: args.name,
      },
      resolvePrompt(args.prompt),
    )
export const runPlanned =
  (
    deps: Readonly<{
      runWorkflow: typeof runWorkflow
      warn: (line: string) => void
    }>,
  ) =>
  (request: TWorkflowArgs): Promise<number> => {
    const planned = safeParseSettlement(() =>
      plannedActivities(request, loadConfigWithNotes(request.config).config),
    )
    if (planned.status === 'error') {
      deps.warn(errorMessage(planned.error))
      return Promise.resolve(EXIT.USAGE)
    }
    return deps.runWorkflow(request, planned.data)
  }
