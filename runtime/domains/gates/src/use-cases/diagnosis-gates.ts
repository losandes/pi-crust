import type { TGate } from '../../../../lib/contracts'
import {
  addCheck,
  diagnosisOutput,
  emptyReport,
} from '../../../../lib/contracts'
import type { TPublication } from '../typedefs/publication'

/**
 * A diagnosis must be able to show its work.
 *
 * Three claims that cost nothing to check and everything to get wrong:
 *
 *   - `reproduced: true` with no activities is a reproduction nobody else can run,
 *     which is indistinguishable from one that never happened.
 *   - `confidence: "confirmed"` without a reproduction is the exact confusion
 *     this stage exists to stop — a cause reasoned about, labelled as found.
 *   - `reproduced: false` with no unresolved question asks nobody for the
 *     thing that would make progress possible, so the run ends quietly rather
 *     than escalating.
 *
 * What it deliberately does NOT check is whether the cause is right. Nothing
 * mechanical can, which is why the fields exist for a human to read.
 */
export const reproductionSupported: TGate = {
  name: 'reproduction_supported',
  check: (envelope) => {
    const claim = envelope as Readonly<{
      reproduced?: boolean
      steps_to_reproduce?: readonly string[]
      confidence?: string
      unresolved?: readonly unknown[]
    }>
    const reproduced = claim.reproduced === true
    const activities = claim.steps_to_reproduce ?? []
    const unresolved = claim.unresolved ?? []

    const withSteps = addCheck(
      emptyReport,
      'steps_to_reproduce',
      !reproduced || activities.length > 0,
      reproduced
        ? `${activities.length} activity(s) recorded`
        : 'not reproduced, so no activities are required',
    )
    const withConfidence = addCheck(
      withSteps,
      'confidence',
      claim.confidence !== 'confirmed' || reproduced,
      claim.confidence === 'confirmed' && !reproduced
        ? 'confirmed without a reproduction — a cause you reasoned to is at most likely'
        : `confidence: ${claim.confidence ?? '(none)'}`,
    )
    return addCheck(
      withConfidence,
      'escalation',
      reproduced || unresolved.length > 0,
      reproduced
        ? 'reproduced, so nothing needs asking'
        : 'could not reproduce and asked nobody — say what you would need in unresolved',
    )
  },
}

export const diagnosisContract: TPublication = {
  contract: 'diagnosis',
  envelopes: [diagnosisOutput],
  gates: [reproductionSupported],
}
