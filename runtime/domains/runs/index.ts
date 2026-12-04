/** The engine that executes a run and reports it */

export { seedBranch } from './src/data/branch-seed'
export {
  recordedInvocation,
  sessionDirOf,
} from './src/data/recorded-invocation'
export {
  resumeRecordedRun,
  type TAttachment,
  type TResume,
  type TResumption,
} from './src/data/resume-recorded-run'
export { crustArgv, RUN_RECIPE, shellLine } from './src/use-cases/command-line'
export {
  consultActivity,
  type TConsultPorts,
} from './src/use-cases/consult-activity'
export { createRun } from './src/use-cases/create-run'
export {
  answerText,
  decideRun,
  decideRunWith,
  isVerb,
  type TDecideArgs,
  type TVerb,
  VERBS,
} from './src/use-cases/decide-run'
export {
  ANSWER_FILENAME,
  ANSWER_RECORD_FILENAME,
} from './src/use-cases/human-gate'
export {
  earlierVersionReason,
  INVOCATION_FILENAME,
  invocationOf,
  RESUME_FLAG,
  RESUME_SHORT,
  RUN_ID_FLAG,
  RUN_ID_SHORT,
  resumeArgv,
  type TInvocation,
} from './src/use-cases/invocation'
export {
  parseModelOverrides,
  type TModelOverride,
} from './src/use-cases/parse-model-overrides'
export {
  gateLines,
  MARKS,
  renderReport,
  resumeCommand,
} from './src/use-cases/render-report'
export {
  displayLabel,
  RUN_LABEL_WIDTH,
  RUN_NAME_MAX,
  runLabel,
  runName,
} from './src/use-cases/run-label'
export { runWorkflow } from './src/use-cases/run-workflow'
export { freshSessionId } from './src/use-cases/start-session'
export {
  steerBranch,
  steerOverwrite,
  type TSteerPorts,
} from './src/use-cases/steer-run'
export {
  type TCliArgs,
  type TWorkflowArgs,
  workflowArgs,
} from './src/use-cases/workflow-args'
