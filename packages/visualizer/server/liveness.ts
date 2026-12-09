import {
  DIED_REASON,
  type TRunLiveness,
} from '@polyn/pi-crust-core/run-liveness'
import type { ActivityRun, Session } from '../shared/types'

export type TRunFacts = Readonly<{
  liveness: TRunLiveness
  lastEventAt: string | undefined
}>
export const presentRun =
  (facts: TRunFacts) =>
  <
    TSession extends Readonly<
      Pick<Session, 'status' | 'started_at' | 'ended_at'>
    >,
    TActivityRun extends Readonly<
      Pick<ActivityRun, 'status' | 'error' | 'ended_at'>
    >,
  >(
    run: Readonly<{ session: TSession; activityRuns: readonly TActivityRun[] }>,
  ): Readonly<{ session: TSession; activityRuns: readonly TActivityRun[] }> => {
    if (run.session.status !== 'running' || facts.liveness !== 'dead')
      return run
    const endedAt = facts.lastEventAt ?? run.session.started_at
    return {
      session: { ...run.session, status: 'fail', ended_at: endedAt },
      activityRuns: run.activityRuns.map((row) =>
        row.status === 'running'
          ? {
              ...row,
              status: 'fail',
              error: row.error ?? DIED_REASON,
              ended_at: endedAt,
            }
          : row,
      ),
    }
  }
