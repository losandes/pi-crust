import type { TActivityRunState, TRunState } from '../../../../lib/contracts'
import { activityRunsToCarry } from '../../../handoff'
import type { TWorkReference } from '../../../imports'

export const carriedFrom = (
  activityRuns: readonly TActivityRunState[],
): readonly TActivityRunState[] =>
  activityRunsToCarry(activityRuns, undefined).filter(
    (row) => row.name !== 'request' && row.name !== 'import',
  )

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
    if (
      given.resume &&
      given.runId !== undefined &&
      deps.readState(given.runId)?.completed.includes('import')
    )
      return []
    const state = deps.readState(source.runId)
    return state === undefined ? [] : carriedFrom(state.activityRuns)
  }
