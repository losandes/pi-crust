import type { TActivityRunState, TRunState } from '../../../../lib/contracts'
import { activityRunsToCarry } from '../../../handoff'
import type { TWorkReference } from '../../../imports'

export const carriedFrom = (
  activityRuns: readonly TActivityRunState[],
): readonly TActivityRunState[] =>
  activityRunsToCarry(activityRuns, undefined).filter(
    (row) => row.name !== 'request' && row.name !== 'import',
  )

export const importRecorded =
  (deps: Readonly<{ readState: (runId: string) => TRunState | undefined }>) =>
  (given: Readonly<{ runId: string | undefined; resume: boolean }>): boolean =>
    given.resume &&
    given.runId !== undefined &&
    (deps.readState(given.runId)?.completed.includes('import') ?? false)

export const importedRunCarry =
  (deps: Readonly<{ readState: (runId: string) => TRunState | undefined }>) =>
  (
    given: Readonly<{
      imports: readonly TWorkReference[]
      runId: string | undefined
      resume: boolean
    }>,
  ): readonly TActivityRunState[] => {
    const source = given.imports.find((item) => item.kind === 'run')
    if (source === undefined || source.kind !== 'run') return []
    if (importRecorded(deps)(given)) return []
    const state = deps.readState(source.runId)
    return state === undefined ? [] : carriedFrom(state.activityRuns)
  }
