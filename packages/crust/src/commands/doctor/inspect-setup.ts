import { resolve } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import {
  configDiagnostic,
  loadConfigWithNotes,
  probeDirectory,
  probeFile,
} from '../../domains/config'
import { resolveLookupPaths } from '../../domains/workspace'
import { machineConfigDir } from '../../lib/system'
import type { TCommandPorts } from '../_args/command'
import { checkedCatalogueDocument } from '../_use-cases/catalogue'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'

export type TDoctorReport = Readonly<{
  schema_version: 1
  cli: Readonly<{ version: string }>
  repository: Readonly<{
    detected: boolean
    initialized: boolean
    root?: string
  }>
  machine: Readonly<{ config_dir: string; present: boolean }>
  config: Readonly<{
    valid: boolean
    path?: string
    errors: readonly string[]
    warnings: readonly string[]
  }>
  trace: Readonly<{ db_path?: string }>
}>

type TInput = Readonly<
  Pick<TCommandPorts, 'env' | 'cwd' | 'repositoryRoot'> & {
    version: string
    config?: string
    db?: string
  }
>

export const inspectSetup = (input: TInput): TDoctorReport => {
  const selected = resolveConfigPath(input)(input.config)
  const path =
    input.config !== undefined || input.repositoryRoot !== undefined
      ? resolve(input.cwd, selected)
      : undefined
  const directory = machineConfigDir(input.env)
  const machine = probeDirectory(directory)
  const machineErrors =
    machine === 'not-a-directory'
      ? [`${directory}: the machine configuration location is not a directory`]
      : machine === 'unlistable'
        ? [`${directory}: the machine configuration location cannot be read`]
        : machine === 'unreachable'
          ? [
              `${directory}: the machine configuration location cannot be reached`,
            ]
          : []
  const loaded = safeParseSettlement(() =>
    loadConfigWithNotes(selected, input.env),
  )
  const catalogue =
    loaded.status === 'ok'
      ? safeParseSettlement(() => checkedCatalogueDocument(loaded.data.config))
      : undefined
  const errors = [
    ...machineErrors,
    ...(loaded.status === 'error' ? [configDiagnostic(loaded.error)] : []),
    ...(catalogue?.status === 'error'
      ? ['the catalogue is invalid; run crust list for the reason']
      : []),
  ]
  const location =
    loaded.status === 'ok' && errors.length === 0
      ? safeParseSettlement(() =>
          input.db === undefined
            ? resolveLookupPaths(
                loaded.data.config,
                input.repositoryRoot ?? input.cwd,
                input.env,
              ).db
            : resolve(input.cwd, input.db),
        )
      : undefined
  const finalErrors = [
    ...errors,
    ...(location?.status === 'error'
      ? [
          'the trace database location cannot be resolved from the data directory setting',
        ]
      : []),
  ]
  return {
    schema_version: 1,
    cli: { version: input.version },
    repository: {
      detected: input.repositoryRoot !== undefined,
      initialized:
        input.repositoryRoot !== undefined &&
        path !== undefined &&
        probeFile(path) === 'readable',
      ...(input.repositoryRoot === undefined
        ? {}
        : { root: input.repositoryRoot }),
    },
    machine: {
      config_dir: directory,
      present: machine === 'present' || machine === 'unlistable',
    },
    config: {
      valid: finalErrors.length === 0,
      ...(path === undefined ? {} : { path }),
      errors: finalErrors,
      warnings: loaded.status === 'ok' ? loaded.data.warnings : [],
    },
    trace: location?.status === 'ok' ? { db_path: location.data } : {},
  }
}
