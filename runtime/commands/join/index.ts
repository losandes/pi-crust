import {
  resolveRunDirectory,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import {
  openPiSession,
  piPath,
  resolvePiSessionFileById,
} from '../../domains/agents/index'
import { loadConfig } from '../../domains/config/index'
import { joinArgv, resolveJoin } from '../../domains/handoff/index'
import {
  readRunState,
  resolveAgentSessionByAgent,
  runHasLiveProcess,
} from '../../domains/trace/index'
import { resolveDataPaths } from '../../domains/workspace/index'
import { EXIT } from '../../lib/contracts/index'
import { dbPathFromEnv } from '../../lib/system/index'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { activityArg, runIdArg } from '../_args/shared-args'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'

export const joinCommand = (
  deps: Readonly<{ piBinary: () => string; open: typeof openPiSession }>,
) => {
  const command = defineCommand({
    ...({
      name: 'join',
      group: 'steering a run',
      summary: "step into a stopped run's conversation",
      examples: ['crust join 9d67c31f build'],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({ runId: runIdArg, activity: activityArg }),
    handler: (ports) => async (args) => {
      const { runId, activity } = args
      const piBinary = deps.piBinary()
      const config = safeParseSettlement(() =>
        loadConfig(resolveConfigPath(ports)(undefined)),
      )
      if (config.status === 'error') {
        ports.warn(`join: ${config.error.message}`)
        return EXIT.FAILED
      }
      const paths = resolveDataPaths(config.data, ports.cwd, ports.env)
      const dbPath = dbPathFromEnv(ports.env) ?? paths.db
      const target = resolveJoin({
        runDirectory: resolveRunDirectory({
          dbPath,
          sessionsDir: sessionsDirIn(paths.dataDir),
        }),
        runState: (id) => readRunState(dbPath, id),
        hasLiveProcess: (id) => runHasLiveProcess(dbPath, id),
        agentSession: resolveAgentSessionByAgent(dbPath),
        sessionFile: (dir, id) => resolvePiSessionFileById(dir)(id),
      })({ runId, activity })
      if (target.status === 'error') {
        ports.warn(`join: ${target.error.message}`)
        return EXIT.FAILED
      }
      const opened = await deps.open(
        joinArgv(piBinary, target.data.sessionFile),
      )
      if (opened.status === 'error') {
        ports.warn(`join: could not start ${piBinary}: ${opened.error.message}`)
        return EXIT.FAILED
      }
      return opened.data
    },
  })
  return command
}
export default joinCommand({ piBinary: piPath, open: openPiSession })
