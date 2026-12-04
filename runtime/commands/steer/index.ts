import { resolve } from 'node:path'
import { z } from 'zod'
import { repositoryPathAt } from '../../../lib/repository-path'
import { runIdTaken, sessionsDirIn } from '../../../lib/run-directories'
import { loadConfig } from '../../domains/config'
import {
  freshSessionId,
  resumeRecordedRun,
  steerBranch,
  steerOverwrite,
  type TResume,
} from '../../domains/runs'
import { resolveDataPaths } from '../../domains/workspace'
import { DEFAULT_DB } from '../../lib/contracts'
import {
  configPathFromEnv,
  dbPathFromEnv,
  newId,
  nowIso,
} from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { activityArg, runIdArg } from '../_args/shared-args'
export const steerCommand = (deps: Readonly<{ resume: TResume }>) => {
  const command: TRunnableCommand = defineCommand({
    ...({
      name: 'steer',
      group: 'steering a run',
      summary: 'send a run back to an activity with new instructions',
      examples: [
        'crust steer 9d67c31f build --overwrite "use the registry, not the map"',
        'crust steer 9d67c31f build --branch --seeding fresh "start over"',
      ],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({
      runId: runIdArg,
      activity: activityArg,
      instruction: {
        kind: 'positional',
        variadic: true,
        usage: '"instruction"',
        description: 'what to change',
        schema: z.string().trim().min(1),
      },
      overwrite: {
        kind: 'switch',
        flag: '--overwrite',
        usage: '--overwrite',
        description:
          'the steered activities rewrite their own documents; the path you are steering away from is not kept',
        schema: z.boolean().default(false),
      },
      branch: {
        kind: 'switch',
        flag: '--branch',
        usage: '--branch',
        description:
          'a new run, seeded from this one up to the branch point; both outcomes stay readable side by side',
        schema: z.boolean().default(false),
      },
      seeding: {
        kind: 'value',
        flag: '--seeding',
        usage: '--seeding fork|fresh',
        description:
          '--branch only; fork (the default) copies each agent’s own conversation, fresh starts over against the handoff documents',
        schema: z.string().optional(),
      },
      branchId: {
        kind: 'value',
        flag: '--branch-id',
        usage: '--branch-id <id>',
        description:
          '--branch only; names the branch’s run id instead of minting one',
        schema: z.string().optional(),
      },
    }),
    handler: (ports) => (args) =>
      Promise.resolve(
        (() => {
          if (args.overwrite === args.branch)
            return reportUsage(
              ports,
              command,
            )(['choose exactly one of --overwrite and --branch'])
          const cfg = loadConfig(configPathFromEnv(ports.env))
          const resolved = resolveDataPaths(cfg, ports.cwd, ports.env)
          const dbPath = resolve(
            dbPathFromEnv(ports.env) ?? resolved.db ?? DEFAULT_DB,
          )
          const dataDir = resolved.dataDir

          if (args.overwrite) {
            return steerOverwrite({
              say: ports.say,
              resume: deps.resume,
              now: nowIso,
              repositoryPathAt,
            })({
              dbPath,
              dataDir,
              runId: args.runId,
              activity: args.activity,
              note: args.instruction,
            })
          }

          const branchId =
            args.branchId ??
            freshSessionId(
              () => newId(8),
              runIdTaken({ dbPath, sessionsDir: sessionsDirIn(dataDir) }),
            )
          return steerBranch({
            say: ports.say,
            resume: deps.resume,
            now: nowIso,
            repositoryPathAt,
          })({
            dbPath,
            dataDir,
            runId: args.runId,
            activity: args.activity,
            note: args.instruction,
            seeding: args.seeding === 'fresh' ? 'fresh' : 'fork',
            branchId,
          })
        })(),
      ),
  })
  return command
}
export default steerCommand({ resume: resumeRecordedRun })
