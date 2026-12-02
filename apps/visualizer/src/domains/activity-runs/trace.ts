// Trace readers stay independent of the domain's detail panels and their UI dependencies.
export { ActivityRunDots } from './src/_components/ActivityRunDots'
export { fetchEnvelopes } from './src/io/fetch-envelopes'
export { fetchGates } from './src/io/fetch-gates'
export type {
  TRegression,
  TRegressionMarks,
  TRegressions,
} from './src/usecases/derive-regressions'
export {
  deriveRegressions,
  REGRESSION_GLYPH,
  regressionFor,
  regressionTitle,
  reviewRunIds,
  revisingRunAfter,
} from './src/usecases/derive-regressions'
export { byStart } from './src/usecases/order'
