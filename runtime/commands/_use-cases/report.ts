import {
  resolveRunDirectory,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import {
  errorMessage,
  safeParseSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { loadConfig } from '../../domains/config'
import {
  recordedInvocation,
  renderReport,
  sessionDirOf,
} from '../../domains/runs'
import { readRunState, resolveWaits } from '../../domains/trace'
import { repoRoot, resolveDataPaths } from '../../domains/workspace'
import { DEFAULT_DB, EXIT } from '../../lib/contracts'
import { dbPathFromEnv } from '../../lib/system'
import { writeLine } from '../../lib/terminal'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { configArg, dbArg, runIdArg } from '../_args/shared-args'
import { resolveConfigPath } from './resolve-config-path'
/** `--db` or `CRUST_DB` wins; else the crust.db inside defaults.data_dir; else the default. */
export const resolveDbPath = (
  args: Readonly<{ db: string | undefined; config: string }>,
): string => {
  if (args.db !== undefined) {
    return args.db
  }
  const cfg = safeParseSettlement(() => loadConfig(args.config))
  return cfg.status === 'ok'
    ? resolveDataPaths(cfg.data, repoRoot()).db
    : DEFAULT_DB
}

export const resolveSessionDir = (
  args: Readonly<{ db: string | undefined; config: string }>,
  dbPath: string,
  runId: string,
): string => {
  const cfg = safeParseSettlement(() => loadConfig(args.config))
  return cfg.status === 'ok'
    ? resolveRunDirectory({
        dbPath,
        sessionsDir: sessionsDirIn(
          resolveDataPaths(cfg.data, repoRoot()).dataDir,
        ),
      })(runId)
    : sessionDirOf(dbPath, runId)
}

const META = {
  report: {
    name: 'report',
    group: 'reading the trace',
    summary: 'where a run got to, and what to run to finish it',
    examples: ['crust report', 'crust report 9d67c31f'],
    env: [],
    repository: true,
  } as const,
  'report-json': {
    name: 'report-json',
    group: 'reading the trace',
    summary: 'the same, as JSON for an agent to parse',
    examples: ['crust report-json 9d67c31f'],
    env: [],
    repository: true,
  } as const,
}
const commonArgs = {
  runId: { ...runIdArg, schema: z.string().optional() },
  db: dbArg,
  config: configArg,
} as const
const jsonArgs = {
  runId: commonArgs.runId,
  json: {
    kind: 'switch',
    flag: '--json',
    usage: '--json',
    description: 'print the run state as JSON',
    schema: z.boolean().default(false),
  },
  db: dbArg,
  config: configArg,
} as const
export const reportCommand = (name: 'report' | 'report-json') => {
  const command: TRunnableCommand = defineCommand({
    ...META[name],
    args: defineArgs(name === 'report' ? jsonArgs : commonArgs),
    handler: (ports) => (parsed) =>
      Promise.resolve()
        .then(() => {
          const args = {
            ...parsed,
            json:
              name === 'report-json' ||
              ('json' in parsed && parsed.json === true),
            db: parsed.db ?? dbPathFromEnv(ports.env),
            config: resolveConfigPath(ports)(parsed.config),
          }
          const dbPath = resolveDbPath(args)
          const state = readRunState(dbPath, args.runId)
          if (state === undefined) {
            return reportUsage(
              ports,
              command,
            )([
              `no session found in ${dbPath}${args.runId ? ` for run_id '${args.runId}'` : ''}`,
            ])
          }
          writeLine(
            args.json
              ? JSON.stringify(state, undefined, 2)
              : renderReport(
                  state,
                  (() => {
                    const record = recordedInvocation(
                      resolveSessionDir(args, dbPath, state.run_id),
                    )
                    return record.kind === 'recorded'
                      ? record.invocation
                      : undefined
                  })(),
                  resolveWaits(dbPath, state.run_id).at(-1),
                ),
          )
          if (state.status === 'stopped') return EXIT.STOPPED
          if (state.status === 'waiting') {
            return EXIT.WAITING
          }
          if (state.status === 'running') {
            return EXIT.RUNNING
          }
          return state.status === 'success' &&
            (state.resume_from === undefined || state.ended !== undefined)
            ? EXIT.SUCCESS
            : EXIT.FAILED
        })
        .catch((error) => reportUsage(ports, command)([errorMessage(error)])),
  })
  return command
}
