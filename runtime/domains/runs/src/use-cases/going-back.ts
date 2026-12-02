import type { TRun } from '../../../../lib/contracts'
import { regressionNote } from '../../../gates'
import type { TRefusal } from './attempts'

/** An Activity chose to go back, or a failed check sent the run back. */
export type TReturnKind = 'chosen' | 'failed-check'

export type TReturn = Readonly<{
  kind: TReturnKind
  from: string
  to: string
  instance: string
  because: string
}>

export const recordReturn =
  (run: TRun) =>
  (went: TReturn): void => {
    run.tracer.event({
      run_id: run.runId,
      type: 'log',
      name: 'regression',
      payload: { ...went },
    })
    run.console.note(regressionNote(went))
  }

export const recordNoReturn =
  (run: TRun) =>
  (
    stayed: Readonly<{
      outcome: 'exhausted' | 'refused'
      kind: TReturnKind
      from: string
      reason: string
      refusal: TRefusal | undefined
    }>,
  ): void => {
    const { outcome, kind, from, reason, refusal } = stayed
    run.tracer.event({
      run_id: run.runId,
      type: 'log',
      name: `regression_${outcome}`,
      payload: {
        from,
        reason,
        kind,
        ...(refusal === undefined
          ? {}
          : {
              instance: refusal.instance,
              attempts: refusal.attempts,
              spent: refusal.spent,
            }),
      },
    })
    run.console.note(
      outcome === 'exhausted' ? reason : `regression refused: ${reason}`,
    )
  }
