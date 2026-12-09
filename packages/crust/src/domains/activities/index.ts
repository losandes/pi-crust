/** What an Activity is, which ones exist, and what running one means */

export {
  canonicalActivityName,
  canonicalActivityNames,
  registryFaults,
} from './src/use-cases/activity-registry'
export { agentActivity } from './src/use-cases/agent-activity'
export type { TAgentPorts } from './src/use-cases/execute-agent'
export { liveAgent, reserveForkSession } from './src/use-cases/execute-agent'
export { forkSource } from './src/use-cases/fork-source'
export type {
  TDeliveryPorts,
  TTerminalActivity,
} from './src/use-cases/gh-pull-request'
export { listSupersedingHandoffs } from './src/use-cases/list-superseding-handoffs'
export {
  envelopeHistoryPath,
  readEnvelope,
  readHistoryEnvelope,
} from './src/use-cases/read-envelope'
export {
  requiredAgents,
  runnableActivities,
  terminalActivityFor,
  unknownActivityNames,
} from './src/use-cases/resolve-activities'
