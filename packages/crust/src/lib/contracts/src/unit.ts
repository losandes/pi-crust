/**
 * A Work Unit: what the engine runs in one go, and gates after.
 *
 * A Lifecycle's Stages become Units before execution, and the mapping is
 * where the two strategies differ:
 *
 *     serial      one Unit per Activity — the chain pauses between them
 *     concurrent  one Unit for the whole Stage — they start together
 *
 * That is the entire implementation of "an Activity gate in a concurrent
 * Stage is lifted to the Stage boundary". The gate always fires after a Unit;
 * making a concurrent Stage a single Unit is what stops an Activity that
 * raised a question from killing its in-flight siblings, and making a serial
 * Stage several Units lets the chain pause as soon as a question is raised.
 *
 * No special case in the driver decides this. The shape of the Unit list
 * already says it.
 */

import type { TStageStrategy } from './lifecycle'
import type { TActivity } from './runnable-activity'

export type TUnit = Readonly<{
  /** the Stage these Activities came from, for gates and for the trace */
  stage: string
  strategy: TStageStrategy
  /** one for a serial Activity; the whole Stage when it is concurrent */
  activities: readonly TActivity[]
  /** whether this is the last Unit of its Stage, which is where after-stage tasks run */
  endsStage: boolean
}>
