import { z } from 'zod'
import { writePendingEngineerAction } from '../../../lib/engineer-actions'
import {
  resolveRunDirectory,
  sessionsDirIn,
} from '../../../lib/run-directories'
import { loadConfig } from '../../domains/config'
import { resumeRecordedRun, type TResume } from '../../domains/runs'
import { readRunState } from '../../domains/trace'
import { resolveLookupPaths } from '../../domains/workspace'
import { nowIso } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { detachArg, noteArg, runIdArg } from '../_args/shared-args'
import { processNote } from '../_use-cases/process-note'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'
export const resumeCommand = (deps: Readonly<{ resume: TResume }>) => {
  const command = defineCommand({
    ...({
      name: 'resume',
      group: 'steering a run',
      summary:
        'pick a stopped run back up, optionally with a note every activity from here reads',
      examples: [
        'crust resume 9d67c31f --note "I fixed the failing migration"',
      ],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({
      runId: runIdArg,
      note: {
        ...noteArg,
        description:
          "a standing instruction every activity from here reads, through the run's own steering.md — not a message to a live agent",
        schema: z.string().min(1).optional(),
      },
      detach: detachArg,
    }),
    handler: (ports) => async (args) => {
      const cfg = loadConfig(resolveConfigPath(ports)(undefined))
      const { db: dbPath, dataDir } = resolveLookupPaths(
        cfg,
        ports.cwd,
        ports.env,
      )
      const runDir = resolveRunDirectory({
        dbPath,
        sessionsDir: sessionsDirIn(dataDir),
      })(args.runId)
      if (readRunState(dbPath, args.runId) === undefined) {
        ports.say(`no run ${args.runId} in ${dbPath}`)
        return 1
      }
      const note =
        args.note === undefined
          ? ''
          : processNote({ dbPath, say: ports.say })({
              runId: args.runId,
              runDir,
              note: args.note,
              from: ports.env.USER ?? 'a developer',
            }).text
      writePendingEngineerAction(runDir)({
        action: 'resume',
        text: note,
        activity: '',
        at: nowIso(),
      })
      const resumed = deps.resume(runDir, args.detach ? 'detached' : 'attached')
      ports.say(
        resumed.started ? `resumed: ${resumed.command}` : resumed.reason,
      )
      return resumed.started ? ((await resumed.finished) ?? 0) : 1
    },
  })
  return command
}
export default resumeCommand({ resume: resumeRecordedRun })
