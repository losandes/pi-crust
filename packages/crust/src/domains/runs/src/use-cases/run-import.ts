import { sessionsDirIn } from '@polyn/pi-crust-core/run-directories'
import {
  activityRunParams,
  IMPORT_NAME,
  importOutput,
  type TActivityRunState,
  type TImportOutput,
  type TRun,
} from '../../../../lib/contracts'
import { fileExists, writeText } from '../../../../lib/system'
import { envelopeHistoryPath, readHistoryEnvelope } from '../../../activities'
import {
  importWork,
  liveImport,
  type TImportPorts,
  type TWorkReference,
} from '../../../imports'
import { resolveDataPaths } from '../../../workspace'
import { runSourcePorts } from '../data/run-source'
import { skipIfDone } from './resume'

export const IMPORT_RUN_PARAMS = activityRunParams({
  name: IMPORT_NAME,
  kind: 'code',
  owner: 'pi-crust',
  description:
    'Bring earlier work named with --import into the handoff directory before any Activity runs',
})

export const runImport =
  (ports?: TImportPorts) =>
  (
    params: Readonly<{
      run: TRun
      fork: Readonly<{ activity: string; sessionId: string }> | undefined
      sources: readonly TWorkReference[]
      carry: readonly TActivityRunState[]
      chain: readonly string[]
    }>,
  ): Promise<TImportOutput | undefined> => {
    const { run } = params
    return skipIfDone(
      run,
      IMPORT_RUN_PARAMS,
      (handle) => {
        const { dataDir } = resolveDataPaths(run.cfg, run.repoRoot)
        const resolved = ports ?? {
          ...liveImport,
          ...runSourcePorts({
            run,
            store: {
              dbPath: run.tracer.dbPath,
              sessionsDir: sessionsDirIn(dataDir),
            },
            carry: params.carry,
            ownerActivityRunId: handle.activityRun.activity_run_id,
            now: liveImport.now,
          }),
        }
        const result = importWork(resolved)({
          fork: params.fork,
          sources: params.sources,
          chain: params.chain,
          cwd: process.cwd(),
          repoRoot: run.repoRoot,
          handoffDir: run.contextHandoffDir,
          activities: run.cfg.activities,
          protectedFiles: run.cfg.defaults.protected_files,
        })
        if (result.status === 'error') throw result.error
        const envelope = importOutput.schema.parse(result.data)
        handle.log({
          sources: envelope.sources.map((source) => source.written).join(', '),
          imported: envelope.documents.filter(
            (document) => document.status === 'imported',
          ).length,
          present: envelope.documents.filter(
            (document) => document.status === 'present',
          ).length,
          comments: envelope.comments.length,
          unattributed: envelope.unattributed.length,
        })
        run.tracer.envelopeRow(
          handle.activityRun,
          IMPORT_NAME,
          importOutput.name,
          JSON.stringify(envelope, undefined, 2),
          true,
        )
        writeText(
          envelopeHistoryPath(run, IMPORT_NAME),
          `${JSON.stringify({ output_type: importOutput.name, ...envelope }, undefined, 2)}\n`,
        )
        return envelope
      },
      () =>
        Promise.resolve().then(() => {
          if (!fileExists(envelopeHistoryPath(run, IMPORT_NAME)))
            return undefined
          const result = readHistoryEnvelope(
            run,
            IMPORT_NAME,
            IMPORT_NAME,
            importOutput,
          )
          if (result.status === 'error') throw result.error
          return result.data
        }),
    )
  }
