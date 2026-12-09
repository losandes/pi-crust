/** Reading and merging package, machine and repository TOML configuration. */

export {
  probeDirectory,
  probeFile,
  type TDirectoryProbe,
  type TFileProbe,
} from './src/data/probe-path'
export { configFaultSchema } from './src/typedefs/config-layer'
export { configDiagnostic } from './src/use-cases/config-diagnostic'
export type { TProvenanceEntry } from './src/use-cases/config-provenance'
export { configProvenance } from './src/use-cases/config-provenance'
export type { TLoadedConfig } from './src/use-cases/load-config'
export {
  loadConfig,
  loadConfigWithNotes,
  resolveAgent,
} from './src/use-cases/load-config'
