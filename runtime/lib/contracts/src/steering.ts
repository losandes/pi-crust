export const STEERING_LABELS = [
  'note',
  'answer',
  'reject',
  'approve',
  'end',
  'amend',
] as const
export type TSteeringLabel = (typeof STEERING_LABELS)[number]
export const DECISIONS = ['approve', 'answer', 'end'] as const
export type TDecision = (typeof DECISIONS)[number]
export const DECISION_LABELS = ['approve', 'answer', 'end', 'reject'] as const
export const STEERING_EVENT = 'developer_note'
export const decisionsFor = (kind: string): readonly TDecision[] =>
  kind === 'escalated' || kind === 'plan' || kind === 'acceptance'
    ? DECISIONS
    : ['end']
