/**
 * What a run got to: the shape the reporter prints and `--resume` reads.
 *
 * This is a wire contract. `report.ts --json` emits exactly this, and an agent
 * branches on it, so a field only changes deliberately. `completed` is a list
 * rather than a Set because JSON has neither.
 */

import { z } from 'zod'
import type { TGateCheck } from './gate'
import type { TEventPayload } from './trace'
import type { TTreeWarning } from './warning'

export type TGateOutcome = Readonly<{
  gate: string
  activityRun: string
  passed: boolean
  violations: readonly string[]
  checks: readonly TGateCheck[]
}>

export type TEnvelopeRecord = Readonly<{
  activityRun: string
  agent: string
  output_type: string
  valid: boolean
  payload: Readonly<Record<string, unknown>>
}>

/**
 * One `log` event, with the name it was filed under.
 *
 * The name matters on replay: the console echoes every activity run line as a `log`
 * too, so "the last log" is usually a human sentence rather than the verdict a
 * code activity recorded. An Activity files its own result under the
 * `step_result` event name — a wire value older traces already carry — and asks
 * for it back by that name.
 */
export type TActivityRunLog = Readonly<{
  name: string
  payload: TEventPayload
}>

export type TActivityRunState = Readonly<{
  seq: number
  activity_run_id: string
  name: string
  kind: string
  owner: string
  description: string
  status: string
  error: string | undefined
  started_at: string | undefined
  ended_at: string | undefined
  gates: readonly TGateOutcome[]
  logs: readonly TActivityRunLog[]
}>

export type TRunState = Readonly<{
  run_id: string
  lifecycle: string
  /** --name, verbatim; '' when none was given */
  name: string
  request: string
  status: string
  stopped: TRunStop | undefined
  /** Set when a person's end decision finalized the run; a run ended as `stopped` has this and no `stopped`. */
  ended: TRunEnd | undefined
  engineer: string
  started_at: string | undefined
  ended_at: string | undefined
  tokens: number
  cost: number
  activityRuns: readonly TActivityRunState[]
  /** activityRun NAMES whose LATEST record is success */
  completed: readonly string[]
  /** first activityRun, in seq order, whose latest record is not success */
  resume_from: string | undefined
  /**
   * Is there anything left to pick up?
   *
   * A run that died, was killed, or stopped for a person has work left even
   * when every Activity Run it RECORDED was green: the Activities it never
   * reached have no rows, so `resume_from` cannot see them. `false` only for
   * a session that finished on its own terms.
   */
  resumable: boolean
  /** failed gates, newest Activity Run per gate, newest activityRun first */
  failed_gates: readonly TGateOutcome[]
  /**
   * What the run could not attribute, and what the path policy refused.
   *
   * Reported rather than acted on: pi-crust cannot tell an agent's write from
   * a developer's save in the same branch, so it names what it saw and leaves
   * the tree alone. Empty for a run that saw nothing worth saying.
   */
  warnings: readonly TTreeWarning[]
  envelopes: readonly TEnvelopeRecord[]
}>

/**
 * What a reporter or a workflow exits with. Something will branch on these.
 *
 * `WAITING` and `RUNNING` exist because the old vocabulary conflated them
 * with failure: a report on a healthy in-flight run exited 1, so `crust
 * report` printed `recipe failed` over a run that was going fine.
 */
export const EXIT = {
  SUCCESS: 0,
  FAILED: 1,
  USAGE: 2,
  WAITING: 3,
  RUNNING: 4,
  STOPPED: 5,
} as const

export type TExitCode = (typeof EXIT)[keyof typeof EXIT]

export const RUN_END_STATUSES = ['success', 'fail', 'stopped'] as const
export type TRunEndStatus = (typeof RUN_END_STATUSES)[number]

export const RUN_ENDED_EVENT = 'run_ended'
const runEndSchema = z.object({
  status: z.enum(RUN_END_STATUSES),
  from: z.string(),
  at: z.string(),
})
export type TRunEnd = Readonly<z.infer<typeof runEndSchema>>
export const runEndFromPayload = (
  payload: Readonly<Record<string, unknown>>,
): TRunEnd | undefined => {
  const parsed = runEndSchema.safeParse(payload)
  return parsed.success ? parsed.data : undefined
}

export const RUN_STOPPED_EVENT = 'run_stopped'
const runStopSchema = z.object({
  cause: z.enum(['abort', 'SIGTERM', 'SIGINT']),
  from: z.string(),
  at: z.string(),
  signalled: z.number().int().nonnegative(),
  killed: z.number().int().nonnegative(),
  survivors: z.array(z.number().int().positive()),
})
export type TStopCause = Readonly<{
  cause: 'abort' | 'SIGTERM' | 'SIGINT'
  from: string
  at: string
}>
export type TRunStop = TStopCause &
  Readonly<{ signalled: number; killed: number; survivors: readonly number[] }>
export const runStopFromPayload = (
  payload: Readonly<Record<string, unknown>>,
): TRunStop | undefined => {
  const parsed = runStopSchema.safeParse(payload)
  return parsed.success ? parsed.data : undefined
}
