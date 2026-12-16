// Re-exports and type declarations only, so bunfig.toml lists this file in
// coveragePathIgnorePatterns. Logic belongs in ./src, beside its own tests.
export {
  readRepositoryIdentity,
  repositoryPathAt,
} from './src/read-repository-identity'
export {
  LOCAL_DIRNAME,
  repositoryPathFromRemote,
  repositoryPathOf,
  type TRepositoryIdentity,
} from './src/repository-path'
