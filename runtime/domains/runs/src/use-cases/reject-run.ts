import type { TActivityRunState, TRejection } from '../../../../lib/contracts'
import { activitiesToReplay, activityRunsToSupersede } from '../../../handoff'
import { recordOverwriteSteer, type TWait } from '../../../trace'

export type TRejectTarget = Readonly<{
  activity: string
  from: string
  keep: readonly string[]
}>

export const rejectTarget = (
  wait: Readonly<Pick<TWait, 'kind' | 'activity' | 'revises'>>,
): TRejectTarget | undefined => {
  if (wait.kind === 'escalated' || wait.kind === 'plan')
    return { activity: wait.activity, from: wait.activity, keep: [] }
  if (wait.kind === 'acceptance' && wait.revises !== undefined)
    return {
      activity: wait.revises.activity,
      from: wait.revises.run,
      keep: wait.revises.reviews,
    }
  return undefined
}

export const rejectionFrom = (
  wait: TWait | undefined,
): TRejection | undefined => {
  if (wait === undefined || rejectTarget(wait) === undefined) return undefined
  const decision = wait.decisions.at(-1)
  if (decision?.decision !== 'reject') return undefined
  if (
    wait.kind !== 'escalated' &&
    wait.kind !== 'plan' &&
    wait.kind !== 'acceptance'
  )
    return undefined
  return {
    kind: wait.kind,
    activity:
      wait.kind === 'acceptance' ? (wait.revises?.run ?? '') : wait.activity,
    text: decision.text,
    from: decision.from,
    at: decision.at,
  }
}

export const sendBackForReject =
  (ports: Readonly<{ now: () => string }>) =>
  (
    params: Readonly<{
      dbPath: string
      runId: string
      activityRuns: readonly TActivityRunState[]
      target: TRejectTarget
      note: string
    }>,
  ): readonly string[] => {
    const { activityRuns, target } = params
    const kept = new Set(
      activityRuns
        .filter((row) => target.keep.includes(row.name))
        .map((row) => row.activity_run_id),
    )
    const superseding = activityRunsToSupersede(
      activityRuns,
      target.from,
    ).filter((id) => !kept.has(id))
    if (superseding.length > 0)
      recordOverwriteSteer(params.dbPath)({
        runId: params.runId,
        activity: target.from,
        note: params.note,
        replaying: activitiesToReplay(activityRuns, target.from).filter(
          (name) => !target.keep.includes(name),
        ),
        superseding,
        now: ports.now,
      })
    return superseding
  }
