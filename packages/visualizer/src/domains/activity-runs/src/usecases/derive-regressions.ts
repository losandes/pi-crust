import type { ActivityRun, RegressionMark } from '../typedefs/activity-run'
import { byStart } from './order'

export type { TRegression, TRegressions } from '@shared/regressions'
export { deriveRegressions, reviewRunIds } from '@shared/regressions'
export const REGRESSION_GLYPH = '\u21b6'

export type TRegressionMarks = ReadonlyMap<string, Readonly<RegressionMark>>

export const regressionFor = <TMark extends RegressionMark>(
  regressions: ReadonlyMap<string, TMark>,
  activityRun: Readonly<Pick<ActivityRun, 'activity_run_id' | 'status'>>,
): TMark | undefined =>
  activityRun.status === 'success'
    ? regressions.get(activityRun.activity_run_id)
    : undefined

export const regressionTitle = (
  name: string,
  regression: Readonly<RegressionMark>,
): string =>
  `${name} — chose to send the run back${regression.to ? ` to ${regression.to}` : ''}${regression.rejected ? ': did not approve' : ''}`

export const revisingRunAfter = (
  activityRuns: readonly ActivityRun[],
  reviews: ReadonlySet<string>,
  activityRun: Readonly<Pick<ActivityRun, 'activity_run_id'>>,
): string | undefined => {
  const ordered = activityRuns.toSorted(byStart)
  const index = ordered.findIndex(
    (row) => row.activity_run_id === activityRun.activity_run_id,
  )
  if (index < 0) return undefined
  const next = ordered
    .slice(index + 1)
    .find((row) => !reviews.has(row.activity_run_id))
  const name = next?.name ?? ''
  return name === 'revise' || name.startsWith('revise-') ? name : undefined
}
