import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { loadConfig } from '../../domains/config'
import { resolveTraceListing } from '../../domains/trace'
import { resolveDataPaths } from '../../domains/workspace'
import { DEFAULT_DB } from '../../lib/contracts'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { configArg, runIdArg } from '../_args/shared-args'
import { resolveConfigPath } from './resolve-config-path'

const META = {
  sessions: {
    name: 'sessions',
    group: 'reading the trace',
    summary: 'the last 10 runs',
    examples: ['crust sessions'],
    env: [],
    repository: true,
  } as const,
  'activity-runs': {
    name: 'activity-runs',
    group: 'reading the trace',
    summary: 'activity run status in sequence',
    examples: ['crust activity-runs 9d67c31f'],
    env: [],
    repository: true,
  } as const,
  tail: {
    name: 'tail',
    group: 'reading the trace',
    summary: 'the live event tail',
    examples: ['crust tail 9d67c31f'],
    env: [],
    repository: true,
  } as const,
  procs: {
    name: 'procs',
    group: 'reading the trace',
    summary: 'what a run has alive right now, with pids',
    examples: ['crust procs 9d67c31f'],
    env: [],
    repository: true,
  } as const,
}
const sessionArgs = { config: configArg } as const
const runArgs = { runId: runIdArg, config: configArg } as const
export const traceCommand = (
  name: 'sessions' | 'activity-runs' | 'tail' | 'procs',
) =>
  defineCommand({
    ...META[name],
    args: defineArgs(name === 'sessions' ? sessionArgs : runArgs),
    handler: (ports) => (args) =>
      Promise.resolve(
        (() => {
          const cfg = safeParseSettlement(() =>
            loadConfig(resolveConfigPath(ports)(args.config)),
          )
          const path =
            cfg.status === 'ok'
              ? resolveDataPaths(cfg.data, ports.cwd, ports.env).db
              : DEFAULT_DB
          const result = resolveTraceListing(path)(
            name,
            'runId' in args && typeof args.runId === 'string'
              ? args.runId
              : undefined,
          )
          if (result.status === 'error') {
            ports.warn(`trace: ${result.error.message}`)
            return 1
          }
          result.data.forEach((line) => {
            ports.say(line)
          })
          return 0
        })(),
      ),
  })
