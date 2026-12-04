import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { constants } from 'node:os'
import { join } from 'node:path'
import { packageProgram, RUNTIME_NAME } from '../../../../lib/system'
import {
  earlierVersionReason,
  INVOCATION_FILENAME,
  resumeArgv,
} from '../use-cases/invocation'
import { recordedInvocation } from './recorded-invocation'
export type TResumption = Readonly<{
  started: boolean
  /** What was run, for the developer to see or to copy if it failed. */
  command: string
  reason: string
  /** Resolves with the run's exit code when attached; undefined when detached. */
  finished?: Promise<number>
}>

/**
 * Whether the caller intends to wait for the run it just restarted.
 *
 * `attached` streams the run's output to this terminal and resolves when it
 * ends, which is what somebody who typed `approve` and is still sitting there
 * expects: starting a run from a terminal and resuming one are the same act,
 * and they should not behave differently.
 *
 * `detached` is for a caller that CANNOT wait — an HTTP handler must answer
 * its request in milliseconds, and the chain it restarted may run for an
 * hour. Its output goes to the session's own log instead.
 */
export type TAttachment = 'attached' | 'detached'

/**
 * Start the run again and return what was run.
 *
 * This used to detach unconditionally, which made resuming feel unlike
 * starting: `crust sdlc` stays attached and prints as it goes, while
 * `approve` printed one line and dropped you back at a prompt with an hour of
 * work happening invisibly. Attachment is not this function's decision — it
 * belongs to whoever called it, because only the caller knows whether it can
 * afford to wait.
 */
export const resumeRecordedRun = (
  sessionDir: string,
  attachment: TAttachment = 'attached',
  entry: string = packageProgram('runtime/cli.ts'),
): TResumption => {
  const recorded = recordedInvocation(sessionDir)
  const runId = sessionDir.split('/').filter(Boolean).at(-1) ?? ''
  if (recorded.kind !== 'recorded')
    return {
      started: false,
      command: '',
      reason:
        recorded.kind === 'earlier-version'
          ? earlierVersionReason(runId)
          : `no ${INVOCATION_FILENAME} in ${sessionDir} — resume it by hand`,
    }
  const argv = [
    entry,
    recorded.invocation.command,
    ...resumeArgv(recorded.invocation.argv, runId),
  ]
  const command = `${RUNTIME_NAME} ${argv.join(' ')}`

  if (attachment === 'detached') {
    /*
     * Output to the session's own log, because there is no terminal to send
     * it to. The caller is an HTTP handler, and the run must outlive the
     * request that asked for it.
     */
    const log = join(sessionDir, 'resume.log')
    const fd = openSync(log, 'w')
    try {
      const child = spawn(process.execPath, argv, {
        cwd: recorded.invocation.cwd,
        stdio: ['ignore', fd, fd],
        env: { ...process.env },
      })
      child.unref()
    } finally {
      closeSync(fd)
    }
    return { started: true, command, reason: '' }
  }

  /*
   * Inherited, not piped: the resumed run draws boxes, clears lines and asks
   * its own questions at the next gate. Piping would strip it of the terminal
   * it is drawing for, and `inherit` also means Ctrl-C reaches the run itself
   * rather than orphaning it behind a dead parent.
   */
  const child = spawn(process.execPath, argv, {
    cwd: recorded.invocation.cwd,
    stdio: 'inherit',
    env: { ...process.env },
  })
  const finished = new Promise<number>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) =>
      resolve(code ?? (signal ? 128 + constants.signals[signal] : 1)),
    )
  })
  return { started: true, command, reason: '', finished }
}

export type TResume = (
  sessionDir: string,
  attachment?: TAttachment,
) => TResumption
