import { readFileSync } from 'node:fs'
import { writePendingEngineerAction } from '@polyn/pi-crust-core/engineer-actions'
import {
  resolveRunDirectory,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import { z } from 'zod'
import { loadConfig } from '../../domains/config'
import {
  rejectTarget,
  resumeRecordedRun,
  sendBackForReject,
  type TResume,
} from '../../domains/runs'
import { readRunState, resolveWaits } from '../../domains/trace'
import { engineerName, resolveLookupPaths } from '../../domains/workspace'
import {
  DECISION_LABELS,
  decisionLabelsFor,
  RUN_END_STATUSES,
} from '../../lib/contracts'
import { nowIso } from '../../lib/system'
import { defineArgs } from '../_args/arg-specs'
import {
  defineCommand,
  reportUsage,
  type TRunnableCommand,
} from '../_args/command'
import { detachArg, fileArg, runIdArg, textArg } from '../_args/shared-args'
import { processNote } from '../_use-cases/process-note'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'
import { resolveText } from '../_use-cases/resolve-text'
export const resumeCommand = (
  deps: Readonly<{ resume: TResume; engineer: () => string }>,
) => {
  const command: TRunnableCommand = defineCommand({
    ...({
      name: 'resume',
      group: 'steering a run',
      summary:
        'pick a stopped run back up — the text is a standing note every later activity reads, or the text of a decision on a waiting run; reject sends the activity the run stopped at back to revise',
      usage:
        '<run-id> [<text> | --file <path>] [--decision approve|answer|reject|end] [--status success|fail|stopped] [--detach]',
      examples: [
        'crust resume 9d67c31f "I fixed the failing migration"',
        'crust resume 9d67c31f --decision reject "the retry path still drops the error"',
        'crust resume 9d67c31f --decision end --status success',
      ],
      env: [],
      repository: true,
    } as const),
    args: defineArgs({
      runId: runIdArg,
      text: textArg,
      file: fileArg,
      decision: {
        kind: 'value',
        flag: '--decision',
        usage: '--decision approve|answer|reject|end',
        description:
          'continue or end a waiting run; end records the run as stopped unless --status names another status',
        schema: z
          .enum(DECISION_LABELS, {
            message: '--decision must be approve, answer, reject or end',
          })
          .optional(),
      },
      status: {
        kind: 'value',
        flag: '--status',
        usage: '--status success|fail|stopped',
        description:
          'the status an ended run is recorded with; accepted only with --decision end, where it defaults to stopped',
        schema: z
          .enum(RUN_END_STATUSES, {
            message: '--status must be success, fail or stopped',
          })
          .optional(),
      },
      detach: detachArg,
    }),
    handler: (ports) => async (args) => {
      if (args.status !== undefined && args.decision !== 'end')
        return reportUsage(
          ports,
          command,
        )(['--status applies only with --decision end'])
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
      const state = readRunState(dbPath, args.runId)
      if (state === undefined) {
        ports.say(`no run ${args.runId} in ${dbPath}`)
        return 1
      }
      const text = resolveText({ read: (path) => readFileSync(path, 'utf8') })({
        text: args.text,
        file: args.file,
      })
      if (text.status === 'error')
        return reportUsage(ports, command)(text.error.messages)
      const refuse = (message: string): number =>
        reportUsage(ports, command)([message])
      if (state.status !== 'waiting' && args.decision !== undefined)
        return refuse(
          `run ${args.runId} is ${state.status}, not waiting for a decision — resume it without --decision`,
        )
      const wait =
        state.status === 'waiting'
          ? resolveWaits(dbPath, args.runId).at(-1)
          : undefined
      const kind = wait?.kind ?? ''
      const choices = decisionLabelsFor({ kind, revises: wait?.revises })
      if (
        state.status === 'waiting' &&
        args.decision === undefined &&
        kind !== 'delivery'
      ) {
        const names =
          choices.length === 1
            ? choices[0]
            : `${choices.slice(0, -1).join(', ')} or ${choices.at(-1)}`
        return refuse(
          `run ${args.runId} is waiting at ${kind} — give --decision ${names}`,
        )
      }
      if (args.decision === 'reject') {
        if (kind === 'delivery')
          return refuse(
            '--decision reject is not available at a delivery wait — nothing was judged; fix what the error names and resume without --decision, or give --decision end',
          )
        if (kind === 'acceptance' && wait?.revises === undefined)
          return refuse(
            "--decision reject is not available at this acceptance wait — no single activity whose work was not accepted can be established from this run's record; give --decision approve, answer or end",
          )
        if (!choices.includes('reject'))
          return refuse(
            `--decision reject is not available at a ${kind} wait — give --decision end`,
          )
        if (kind !== 'escalated' && text.data === '')
          return refuse(
            `--decision reject needs text at a ${kind} wait — give it as words or with --file <path>`,
          )
      }
      if (args.decision !== undefined && !choices.includes(args.decision))
        return refuse(
          `--decision ${args.decision} is not available at a ${kind} wait — ${kind === 'delivery' ? 'resume without --decision to retry delivery, or give --decision end' : 'give --decision end'}`,
        )
      if (args.decision === 'answer' && text.data === '')
        return refuse(
          '--decision answer needs text — give it as words or with --file <path>',
        )
      const note = processNote({
        dbPath,
        say: ports.say,
        from: deps.engineer(),
      })({
        runId: args.runId,
        runDir,
        note: text.data,
        label: args.decision ?? 'note',
        status:
          args.decision === 'end' ? (args.status ?? 'stopped') : undefined,
      }).text
      const target =
        args.decision === 'reject' && wait !== undefined
          ? rejectTarget(wait)
          : undefined
      if (target !== undefined)
        sendBackForReject({ now: nowIso })({
          dbPath,
          runId: args.runId,
          activityRuns: state.activityRuns,
          target,
          note,
        })
      writePendingEngineerAction(runDir)({
        action: args.decision ?? 'resume',
        text: note,
        activity: target?.activity ?? '',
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
export default resumeCommand({
  resume: resumeRecordedRun,
  engineer: engineerName,
})
