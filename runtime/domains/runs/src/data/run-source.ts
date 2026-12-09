import { relative } from 'node:path'
import { resolveRunDirectory } from '@polyn/pi-crust-core/run-directories'
import { fail, safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import type { TActivityRunState, TRun } from '../../../../lib/contracts'
import { handoffDirFor } from '../../../handoff'
import type { TImportPorts } from '../../../imports'
import { readRunState } from '../../../trace'
import { filesUnder, seedBranch } from './branch-seed'

export const runSourcePorts = (
  given: Readonly<{
    run: Pick<TRun, 'runId' | 'sessionDir' | 'contextHandoffDir' | 'nextSeq'>
    store: Readonly<{ dbPath: string; sessionsDir: string }>
    carry: readonly TActivityRunState[]
    ownerActivityRunId: string
    now: () => string
  }>,
): Pick<TImportPorts, 'run' | 'seedRun'> => ({
  run: (id) => {
    if (readRunState(given.store.dbPath, id) === undefined)
      return fail(new Error(`no run ${id} in the trace database`))
    return safeParseSettlement(() => {
      const handoff = handoffDirFor(resolveRunDirectory(given.store)(id))
      return {
        run_id: id,
        files: filesUnder(handoff)
          .map((path) => relative(handoff, path))
          .toSorted(),
        carried: given.carry.map((row) => row.name),
      }
    })
  },
  seedRun: (id) =>
    safeParseSettlement(() => {
      seedBranch({
        dbPath: given.store.dbPath,
        sourceSessionDir: resolveRunDirectory(given.store)(id),
        branchSessionDir: given.run.sessionDir,
        sourceRunId: id,
        branchRunId: given.run.runId,
        carry: given.carry.map((row) => row.activity_run_id),
        seeding: 'fresh',
        at: given.now(),
        into: {
          handoffDir: given.run.contextHandoffDir,
          nextSeq: given.run.nextSeq,
          ownerActivityRunId: given.ownerActivityRunId,
        },
      })
    }),
})
