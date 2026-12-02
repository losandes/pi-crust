import type { ActivityRun } from '../typedefs/activity-run'
import {
  failedAttemptTitle,
  failedTaskTitle,
} from '../usecases/derive-failed-attempts'
import {
  REGRESSION_GLYPH,
  regressionFor,
  regressionTitle,
  type TRegressionMarks,
} from '../usecases/derive-regressions'
import { byStart } from '../usecases/order'

const TONE: Readonly<Partial<Record<string, string>>> = {
  success: 'text-ok',
  fail: 'text-fail',
  running: 'animate-[crust-pulse_1.2s_ease-in-out_infinite] text-busy',
  queued: 'text-faint',
}

const GLYPHS: Readonly<Record<string, string>> = {
  success: '\u25cf',
  running: '\u25d0',
  queued: '\u25cb',
  fail: '\u2717',
}

export const ActivityRunDots = ({
  activityRuns,
  regressions,
  failedAttempts,
  failedTasks,
}: Readonly<{
  activityRuns: readonly ActivityRun[]
  regressions: TRegressionMarks
  failedAttempts: ReadonlySet<string>
  failedTasks: readonly ActivityRun[]
}>) => {
  // By start, not by `seq`: two dots for a concurrent Stage must not claim
  // an order the run did not have.
  const ordered = [...activityRuns, ...failedTasks].toSorted(byStart)
  const taskIds = new Set(failedTasks.map((task) => task.activity_run_id))

  if (ordered.length === 0)
    return <span className="text-faint">{'\u2014'}</span>

  return (
    <span className="inline-flex flex-wrap gap-1 text-base tracking-normal">
      {ordered.map((activityRun) => {
        const status = activityRun.status ?? ''
        const regression = regressionFor(regressions, activityRun)
        const taskFailed = taskIds.has(activityRun.activity_run_id)
        const attemptFailed = failedAttempts.has(activityRun.activity_run_id)
        const failed = taskFailed || attemptFailed
        return (
          <span
            key={activityRun.activity_run_id}
            className={
              regression ? 'text-warn' : failed ? TONE.fail : TONE[status]
            }
            title={
              regression
                ? regressionTitle(activityRun.name ?? '', regression)
                : taskFailed
                  ? failedTaskTitle(activityRun.name ?? '')
                  : attemptFailed
                    ? failedAttemptTitle(activityRun.name ?? '')
                    : `${activityRun.name} \u2014 ${status}`
            }
          >
            {regression
              ? REGRESSION_GLYPH
              : failed
                ? GLYPHS.fail
                : (GLYPHS[status] ?? '\u25cb')}
          </span>
        )
      })}
    </span>
  )
}
