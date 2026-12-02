export type {
  TFailedAttempt,
  TFailedAttempts,
  TFailedCheck,
} from '@shared/failed-attempts'
export { deriveFailedAttempts } from '@shared/failed-attempts'

export const failedAttemptTitle = (name: string): string =>
  `${name} — failed, replaced by a later attempt`

export const failedTaskTitle = (name: string): string =>
  `${name} — repository task failed`
