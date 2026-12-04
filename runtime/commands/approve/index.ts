import { resumeRecordedRun } from '../../domains/runs'
import { decisionCommand } from '../_use-cases/decision-command'
export default decisionCommand('approve')({ resume: resumeRecordedRun })
