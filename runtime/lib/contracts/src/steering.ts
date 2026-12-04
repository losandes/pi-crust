import { z } from 'zod'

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
export const revisesSchema = z.object({
  activity: z.string().min(1),
  run: z.string().min(1),
  reviews: z.array(z.string()),
})
export type TRevises = Readonly<z.infer<typeof revisesSchema>>
export type TRejection = Readonly<{
  kind: 'escalated' | 'plan' | 'acceptance'
  activity: string
  text: string
  from: string
  at: string
}>
export type TDecisionLabel = (typeof DECISION_LABELS)[number]
type TWaitChoice = Readonly<{ kind: string; revises: TRevises | undefined }>
export const rejectAvailable = (wait: TWaitChoice): boolean =>
  wait.kind === 'escalated' ||
  wait.kind === 'plan' ||
  (wait.kind === 'acceptance' && wait.revises !== undefined)

export const decisionLabelsFor = (
  wait: TWaitChoice,
): readonly TDecisionLabel[] =>
  decisionsFor(wait.kind).flatMap((decision): readonly TDecisionLabel[] =>
    decision === 'end' && rejectAvailable(wait)
      ? ['reject', decision]
      : [decision],
  )

export const STEERING_EVENT = 'developer_note'
export const decisionsFor = (kind: string): readonly TDecision[] =>
  kind === 'escalated' || kind === 'plan' || kind === 'acceptance'
    ? DECISIONS
    : ['end']
