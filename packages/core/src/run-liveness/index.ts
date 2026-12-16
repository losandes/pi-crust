// Re-exports and type declarations only, so bunfig.toml lists this file in
// coveragePathIgnorePatterns. Logic belongs in ./src, beside its own tests.
export type { TRunLiveness, TRunProcess } from './src/run-liveness'
export {
  DIED_REASON,
  pidAlive,
  presentedStatus,
  runLiveness,
} from './src/run-liveness'
