/**
 * One Activity, as the registry declares it, made runnable.
 *
 * There used to be a factory per Activity — eight of them in one file, plus
 * three more for the deterministic ones — and the differences between them
 * were owner, output type, gates and what counted as acceptable. All four
 * are configuration now, so there is one factory, and adding an Activity is
 * an edit to `crust.activities.toml` rather than a pull request here.
 *
 * Gates are NOT run from inside this. They are carried on the activity and
 * judged by the driver, because the driver is what knows whether a sibling
 * is still writing to the tree and whether there is budget left to run the
 * Activity again.
 *
 * Replay reads `{sessionDir}/envelope-history/{activity}/envelope.json`,
 * falling back to the per-agent file for older sessions. `executeAgent`
 * persists both the moment an envelope parses. A missing one is reported
 * with the exact path and both ways forward, never papered over
 * with `previous: undefined`: that silence is the bug this mechanism was
 * built to close.
 */

import type {
  TActivity,
  TActivityOptions,
  TPiCrustConfig,
} from '../../../../lib/contracts'
import {
  activityRunName,
  activityRunParams,
  envelopeAccepted,
  envelopeJudges,
} from '../../../../lib/contracts'
import { runChange, runChangeBase } from '../../../policy'
import { resolveBaseBranch, selectedPaths } from '../../../workspace'
import type { TResolvedActivity } from './activity-registry'
import type { TAgentPorts } from './execute-agent'
import { callAgent, liveAgent } from './execute-agent'
import { intakeRejection, intakeViolations } from './intake'
import { readHistoryEnvelope } from './read-envelope'

/** The named scope overrides the run's change; absent both, use the working tree. */
const judgedPaths = (
  cfg: Readonly<Pick<TPiCrustConfig, 'terminal'>>,
  base: string,
): readonly string[] | undefined =>
  base === '' ? undefined : selectedPaths(resolveBaseBranch(cfg, ''))(base)

export const agentActivity = (
  activity: TResolvedActivity,
  options: TActivityOptions,
  ports: TAgentPorts = liveAgent,
): TActivity => {
  const { config, spec, gates } = activity
  const instance = activityRunName(config.name, options.instance)
  const accepted = (envelope: ReturnType<typeof Object>) =>
    envelopeAccepted(spec, envelope as never)

  return {
    name: config.name,
    instance,
    params: activityRunParams({
      name: instance,
      kind: 'agent',
      owner: config.name,
      description: config.purpose,
    }),
    requires: [config.name],
    gates,
    attempts: config.attempts,
    commit: config.commit && options.committing,

    execute: async (ctx, handle) => {
      // Intake first, and before the spawn: a context that was never usable
      // must not cost an agent call to discover. The judgement half of
      // intake is the agent's own, in its `## Intake` instruction.
      const violations = intakeViolations(ctx.previous, ctx.previousStep ?? '')
      if (violations.length > 0) {
        throw new Error(intakeRejection(violations, instance))
      }
      const previous = ctx.previous
      const change =
        envelopeJudges(spec) && options.base === ''
          ? runChange(ports)(ctx.run)
          : undefined
      const changedPaths =
        change?.paths ??
        (envelopeJudges(spec)
          ? judgedPaths(ctx.run.cfg, options.base)
          : undefined)
      const envelope = await callAgent(
        ctx.run,
        handle,
        {
          outputType: spec,
          prompt: ctx.prompt,
          ...(previous === undefined ? {} : { previous }),
          upstream: ctx.upstream,
          cohort: ctx.cohort,
          feedback: ctx.feedback,
          blockingFindings: options.blockingFindings,
          ...(ctx.rejection === undefined ? {} : { rejection: ctx.rejection }),
          committing: config.commit && options.committing,
          ...(changedPaths === undefined ? {} : { changedPaths }),
          ...(change === undefined
            ? envelopeJudges(spec) && options.base !== ''
              ? { changeBase: options.base }
              : {}
            : { changeBase: runChangeBase(change.head) }),
        },
        ports,
      )

      return { previous: envelope, accepted: accepted(envelope) }
    },

    replay: (ctx, participant = config.name) => {
      const settled = readHistoryEnvelope(
        ctx.run,
        participant,
        config.name,
        spec,
      )
      if (settled.status === 'error') {
        throw new Error(
          `cannot resume activityRun '${instance}': ${settled.error.message}. ` +
            'Either drop --resume so it runs again, or run that activity on ' +
            `its own: crust run --activities ${config.name} --run-id ` +
            `${ctx.run.runId} "<the original request>"`,
        )
      }

      return Promise.resolve({
        previous: settled.data,
        accepted: accepted(settled.data),
      })
    },
  }
}
