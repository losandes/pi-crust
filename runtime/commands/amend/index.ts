import { runPiPrint } from '../../domains/agents'
import { consultCommand } from '../_use-cases/consult-command'
export default consultCommand('amend')({ invoke: runPiPrint })
