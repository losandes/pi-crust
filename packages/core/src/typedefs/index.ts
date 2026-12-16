// Re-exports and type declarations only, so bunfig.toml lists this file in
// coveragePathIgnorePatterns. Logic belongs in ./src, beside its own tests.
export {
  errorMessage,
  fail,
  isOk,
  safeParseSettlement,
  settleAsync,
  settledOr,
  succeed,
  type TErrorResult,
  type TSettlement,
  type TSuccessResult,
} from './src/settlement'
