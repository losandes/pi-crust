// Re-exports and type declarations only, so bunfig.toml lists this file in
// coveragePathIgnorePatterns. Logic belongs in ./src, beside its own tests.
export {
  claimRunDirectory,
  forgetRunDirectory,
  RUN_DIRECTORIES_SCHEMA,
  recordedRunDirectories,
  registeredRepositoryPath,
  resolveRunDirectory,
  runIdTaken,
  sessionsDirIn,
  type TRunStore,
} from './src/run-directories'
