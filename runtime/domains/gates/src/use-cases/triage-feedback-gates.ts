import type { TGate } from '../../../../lib/contracts'
import {
  addCheck,
  emptyReport,
  triageFeedbackOutput,
} from '../../../../lib/contracts'
import type { TPublication } from '../typedefs/publication'

type TFeedbackFinding = Readonly<{
  id: string
  author: string
  location: string
  claim: string
  disposition: string
  evidence: string
  remedy: string
  remedy_evidence: string
  criteria: readonly string[]
}>

type TTriageClaim = Readonly<{
  pull_request: Readonly<{
    url: string
    head_branch: string
    checked_commit: string
  }>
  findings: readonly TFeedbackFinding[]
  success_criteria: readonly string[]
  unresolved: readonly unknown[]
}>

const blank = (value: string): boolean => value.trim() === ''
const ids = (findings: readonly TFeedbackFinding[]): string =>
  findings.map((finding) => finding.id || '(blank id)').join(', ')

/** Structural support for triage; the truth of its evidence still needs review. */
export const triageSupported: TGate = {
  name: 'triage_supported',
  check: (envelope) => {
    const claim = envelope as typeof envelope & TTriageClaim
    const findings = claim.findings
    const valid = findings.filter(
      (finding) => finding.disposition === 'valid-in-scope',
    )
    const invalidIds = findings.filter(
      (finding, index) =>
        blank(finding.id) ||
        findings.findIndex((other) => other.id === finding.id) !== index,
    )
    const missingSources = findings.filter((finding) =>
      [finding.author, finding.location, finding.claim].some(blank),
    )
    const missingEvidence = findings.filter((finding) =>
      blank(finding.evidence),
    )
    const rejectedWithoutEvidence = findings.filter(
      (finding) =>
        finding.remedy === 'rejected' && blank(finding.remedy_evidence),
    )
    const wellFormed = (reference: string): boolean =>
      /^SC([1-9]\d*)$/.test(reference) &&
      Number(reference.slice(2)) <= claim.success_criteria.length
    const untraced = findings.filter((finding) =>
      finding.disposition === 'valid-in-scope'
        ? finding.criteria.length === 0 || !finding.criteria.every(wellFormed)
        : finding.criteria.length > 0,
    )
    const uncovered = claim.success_criteria
      .map((_, index) => `SC${index + 1}`)
      .filter(
        (reference) =>
          !valid.some((finding) => finding.criteria.includes(reference)),
      )
    const ambiguous = findings.filter(
      (finding) => finding.disposition === 'ambiguous',
    )

    const withPullRequest = addCheck(
      emptyReport,
      'pull_request',
      Object.values(claim.pull_request).every((value) => !blank(value)),
      'pull_request: url, head_branch and checked_commit must be non-blank',
    )
    const withIds = addCheck(
      withPullRequest,
      'finding ids',
      invalidIds.length === 0,
      ids(invalidIds),
    )
    const withSources = addCheck(
      withIds,
      'sources',
      missingSources.length === 0,
      ids(missingSources),
    )
    const withEvidence = addCheck(
      withSources,
      'evidence',
      missingEvidence.length === 0,
      ids(missingEvidence),
    )
    const withRemedies = addCheck(
      withEvidence,
      'remedies',
      rejectedWithoutEvidence.length === 0,
      ids(rejectedWithoutEvidence),
    )
    const withTracing = addCheck(
      withRemedies,
      'criteria tracing',
      untraced.length === 0,
      ids(untraced),
    )
    const withCoverage = addCheck(
      withTracing,
      'criteria coverage',
      uncovered.length === 0,
      uncovered.join(', '),
    )
    const withValid = addCheck(
      withCoverage,
      'valid in scope',
      valid.length > 0,
      'no finding is valid-in-scope — report status "fail" with the summary "No feedback item was valid and in scope"',
    )
    return addCheck(
      withValid,
      'open questions',
      claim.unresolved.length >= ambiguous.length,
      ids(ambiguous),
    )
  },
}

export const triageFeedbackContract: TPublication = {
  contract: 'triage-feedback',
  envelopes: [triageFeedbackOutput],
  gates: [triageSupported],
}
