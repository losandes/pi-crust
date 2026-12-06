/** Output checks derived from the envelope an Activity reports. */

import type {
  TEnvelopeBase,
  TEnvelopeSpec,
  TGate,
} from '../../../../lib/contracts'
import { indexByName, type TPublication } from '../typedefs/publication'
import { buildContract } from './build-gates'
import { diagnosisContract } from './diagnosis-gates'
import {
  artifactsExist,
  filesNonEmpty,
  jsonParses,
} from './envelope-base-gates'
import { ghIssueContract } from './gh-issue-gates'
import { reviewContract } from './review-gates'
import { triageFeedbackContract } from './triage-feedback-gates'

/** Checks over declared artifacts. They run after every Activity. */
export const ARTIFACT_CHECKS: readonly TGate[] = [
  artifactsExist,
  filesNonEmpty,
  jsonParses,
]

/** A contract's checks are merged because it is in this list. */
const PUBLICATIONS: readonly TPublication[] = [
  buildContract,
  diagnosisContract,
  ghIssueContract,
  reviewContract,
  triageFeedbackContract,
]

const OWN_CHECKS = indexByName(PUBLICATIONS)

/** Artifact checks, then the checks this spec's contract publishes. Never commands. */
export const outputChecks = (
  spec: TEnvelopeSpec<TEnvelopeBase>,
): readonly TGate[] => [...ARTIFACT_CHECKS, ...(OWN_CHECKS[spec.name] ?? [])]

export const activityChecks = (
  activity: Readonly<{ name: string; spec: TEnvelopeSpec<TEnvelopeBase> }>,
): readonly TGate[] => outputChecks(activity.spec)
