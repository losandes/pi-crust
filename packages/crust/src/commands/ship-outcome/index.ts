import { runWorkflow } from '../../domains/runs'
import { lifecycleCommand } from '../_use-cases/lifecycle-command'
export default lifecycleCommand('ship-outcome')({ runWorkflow })
