import { expect, test } from 'bun:test'
import {
  blockingQuestions,
  buildOutput,
  buildOutputSchema,
  contextEnvelopeSchema,
  envelopeAccepted,
  envelopeJudges,
  envelopeNamed,
  genericOutputSchema,
  ghIssueOutputSchema,
  importSourceSchema,
  narrowEnvelope,
  planOutputSchema,
  questionSchema,
  questionsOf,
  regressionOf,
  reviewFindingSchema,
  reviewOutput,
  type TEnvelopeBase,
  triageFeedbackOutputSchema,
} from './envelope'

for (const fields of [
  {},
  {
    session_id: 'source',
    forked_session_id: 'fork',
    forked_activity: 'identify',
  },
]) {
  test(
    [
      'given pi conversation provenance',
      'when parsing an import source',
      'it should retain the session fields and default older records',
    ].join(', '),
    () => {
      // given
      const source = { kind: 'pi-session', ...fields }
      // when
      const actual = importSourceSchema.parse(source)
      // then
      expect(actual.session_id).toBe(fields.session_id ?? '')
      expect(actual.forked_session_id).toBe(fields.forked_session_id ?? '')
      expect(actual.forked_activity).toBe(fields.forked_activity ?? '')
    },
  )
}

const review = {
  status: 'success',
  summary: 'two of three met',
  artifacts: [],
  notes_for_next_agent: '',
  facts: [],
  decisions: [],
  assumptions: [],
  unresolved: [],
  risks: [],
  objective_met: { met: true, evidence: 'checked' },
  regress_to: { activity: '', because: '' },
  approved: false,
  findings: [{ requirement: 'a thing', met: false, evidence: 'src/x.ts:1' }],
  blocking: ['a thing'],
} as unknown as TEnvelopeBase

const build = {
  status: 'success',
  summary: 'built it',
  artifacts: [],
  notes_for_next_agent: '',
  facts: [],
  decisions: [],
  assumptions: [],
  unresolved: [],
  risks: [],
  objective_met: { met: true, evidence: 'checked' },
  regress_to: { activity: '', because: '' },
  changed_files: ['src/x.ts'],
  commit_message: 'do the thing',
  disputes: [],
} as unknown as TEnvelopeBase

test(
  [
    'given typedefs/envelope::planOutputSchema',
    'when a first-attempt plan reports no revision fields',
    'it should default both fields without weakening the build contract',
  ].join(', '),
  () => {
    // given
    const envelope = contextEnvelopeSchema.parse(build)

    // when
    const actual = planOutputSchema.parse(envelope)
    const missingBuildClaim = buildOutputSchema.safeParse(envelope)

    // then
    expect(actual.changed_files).toEqual([])
    expect(actual.disputes).toEqual([])
    expect(missingBuildClaim.success).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::planOutputSchema',
    'when a revised plan reports rewrites and evidenced disputes',
    'it should retain both answers to the reviewers',
  ].join(', '),
  () => {
    // given
    const envelope = {
      ...contextEnvelopeSchema.parse(build),
      changed_files: ['handoff/plan.md'],
      disputes: [{ finding: 'name the file', evidence: 'plan.md:12' }],
    }

    // when
    const actual = planOutputSchema.parse(envelope)

    // then
    expect(actual.changed_files).toEqual(envelope.changed_files)
    expect(actual.disputes).toEqual(
      envelope.disputes.map((dispute) => ({ ...dispute, reason: '' })),
    )
  },
)

for (const severity of ['blocker', 'major', 'nit', undefined] as const) {
  test(
    [
      'given typedefs/envelope::reviewFindingSchema',
      `when a finding reports severity ${severity}`,
      'it should preserve the grade and default an omitted grade to nit',
    ].join(', '),
    () => {
      // given
      const finding = { requirement: 'name the file', met: false, severity }

      // when
      const actual = reviewFindingSchema.parse(finding)

      // then
      expect(actual.severity).toBe(severity ?? 'nit')
    },
  )
}

test(
  [
    'given typedefs/envelope::reviewFindingSchema',
    'when a finding reports an unknown severity',
    'it should reject the grade',
  ].join(', '),
  () => {
    // given
    const finding = {
      requirement: 'name the file',
      met: false,
      severity: 'low',
    }

    // when
    const actual = reviewFindingSchema.safeParse(finding)

    // then
    expect(actual.success).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::narrowEnvelope',
    'when the envelope is the kind the spec describes',
    'it should return it with that type',
  ].join(', '),
  () => {
    // given
    const envelope = review

    // when
    const actual = narrowEnvelope(reviewOutput, envelope)

    // then
    expect(actual?.blocking).toEqual(['a thing'])
  },
)

test(
  [
    'given typedefs/envelope::narrowEnvelope',
    'when handed an envelope of a different kind',
    'it should return undefined, because a claim field cannot be defaulted in',
  ].join(', '),
  () => {
    // given a BUILD envelope, narrowed as though it were a review
    const envelope = build

    // when
    const actual = narrowEnvelope(reviewOutput, envelope)

    // then — `approved`, `findings` and `blocking` are required, so there is
    // no shape here to mistake for a verdict. While they defaulted, this
    // returned `approved: false` and a loop would have revised against a
    // rejection nobody wrote.
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given typedefs/envelope::narrowEnvelope',
    'when two activities share an envelope shape',
    'it should not be asked to tell them apart',
  ].join(', '),
  () => {
    // given the same shape `review` and `code-review` both produce
    const envelope = review

    // when
    const actual = narrowEnvelope(reviewOutput, envelope)

    // then — it parses for either, which is why TActivityContext.previousStep
    // records WHICH activity produced it. Required fields fix the cross-kind
    // confusion; they cannot fix the same-kind one.
    expect(actual?.approved).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::narrowEnvelope',
    'when there is no previous envelope at all',
    'it should return undefined',
  ].join(', '),
  () => {
    // given
    const envelope = undefined

    // when
    const actual = narrowEnvelope(buildOutput, envelope)

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given typedefs/envelope::contextEnvelopeSchema',
    'when an agent omits its assumptions',
    'it should fail to parse rather than report having none',
  ].join(', '),
  () => {
    // given an envelope with every field but one
    const envelope = {
      status: 'success',
      summary: 'did the thing',
      artifacts: [],
      notes_for_next_agent: '',
      facts: [],
      decisions: [],
      unresolved: [],
      risks: [],
      objective_met: { met: true, evidence: 'tests pass' },
      regress_to: { activity: '', because: '' },
    }

    // when
    const actual = contextEnvelopeSchema.safeParse(envelope)

    // then — "no assumptions" is the most consequential claim a stage makes,
    // and a default would have let an omission make it silently. The agent is
    // re-prompted with the error instead.
    expect(actual.success).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::contextEnvelopeSchema',
    'when an agent states that it assumed nothing',
    'it should parse, because an empty list is an answer',
  ].join(', '),
  () => {
    // given
    const envelope = {
      status: 'success',
      summary: 'did the thing',
      artifacts: [],
      notes_for_next_agent: '',
      facts: [{ fact: 'the suite is green', evidence: 'bun test exit 0' }],
      decisions: [],
      assumptions: [],
      unresolved: [],
      risks: [],
      objective_met: { met: true, evidence: 'bun test exit 0' },
      regress_to: { activity: '', because: '' },
    }

    // when
    const actual = contextEnvelopeSchema.safeParse(envelope)

    // then
    expect(actual.success).toBe(true)
  },
)

test(
  [
    'given typedefs/envelope::genericOutputSchema',
    'when a one-shot prompt answers without any lifecycle context',
    'it should parse, because `prompt` is not a stage',
  ].join(', '),
  () => {
    // given
    const envelope = { status: 'success', summary: 'the answer is 42' }

    // when
    const actual = genericOutputSchema.safeParse(envelope)

    // then
    expect(actual.success).toBe(true)
  },
)

test(
  [
    'given a non-review contract',
    'when an envelope reports failure',
    'it should reject the envelope',
  ].join(', '),
  () => {
    // given
    const envelope = { ...build, status: 'fail' } as const
    // when
    const actual = envelopeAccepted(buildOutput, envelope)
    // then
    expect(actual).toBe(false)
  },
)

const question = {
  question: 'which version should ship?',
  consequential: true,
  beyond_this_run: false,
  provisional_answer: 'the current version',
}

const questionCases = [
  {
    name: 'a context envelope',
    envelope: { ...contextEnvelopeSchema.parse(build), unresolved: [question] },
    expected: [question],
  },
  { name: 'no envelope', envelope: undefined, expected: [] },
  {
    name: 'a non-context envelope',
    envelope: { ...build, facts: undefined },
    expected: [],
  },
]

for (const { name, envelope, expected } of questionCases) {
  test(
    [
      'given questionsOf',
      `when reading ${name}`,
      'it should return only parsed context questions',
    ].join(', '),
    () => {
      // given
      // when
      const actual = questionsOf(envelope)
      // then
      expect(actual).toEqual(expected)
    },
  )
}

for (const { level, expected } of [
  { level: 20, expected: [question.question] },
  { level: 50, expected: [] },
]) {
  test(
    [
      'given a consequential question with a reversible answer',
      `when checking blockingQuestions at trust ${level}`,
      'it should retain only questions gated at that level',
    ].join(', '),
    () => {
      // given
      const envelope = {
        ...contextEnvelopeSchema.parse(build),
        unresolved: [question],
      }
      // when
      const actual = blockingQuestions(envelope, level)
      // then
      expect(actual).toEqual(expected)
    },
  )
}

const triageFields = {
  ...contextEnvelopeSchema.parse(build),
  outcome: 'The reviewed defect is addressed',
  success_criteria: ['The defect cannot occur (from F1)'],
  out_of_scope: [],
  constraints: [],
  pull_request: {
    url: 'https://github.com/example/project/pull/1',
    head_branch: 'reviewed',
    checked_commit: 'abc123',
  },
  findings: [
    {
      id: 'F1',
      author: 'reviewer',
      location:
        'review thread src/x.ts:1 https://github.com/example/project/pull/1#discussion_r1',
      claim: 'The defect occurs',
      disposition: 'valid-in-scope',
      evidence: 'src/x.ts:1',
      remedy: 'none',
      remedy_evidence: '',
      criteria: ['SC1'],
    },
  ],
}

for (const { name, input, expected } of [
  { name: 'a complete triage', input: triageFields, expected: true },
  {
    name: 'an unknown disposition',
    input: {
      ...triageFields,
      findings: [{ ...triageFields.findings[0], disposition: 'unverified' }],
    },
    expected: false,
  },
  {
    name: 'missing findings',
    input: { ...triageFields, findings: undefined },
    expected: false,
  },
  {
    name: 'a failed preflight',
    input: {
      ...triageFields,
      status: 'fail',
      outcome: '',
      success_criteria: [],
      findings: [],
      pull_request: { url: '', head_branch: '', checked_commit: '' },
    },
    expected: true,
  },
]) {
  test(
    [
      'given the triage feedback contract',
      `when parsing ${name}`,
      'it should enforce the required triage fields',
    ].join(', '),
    () => {
      // given
      // when
      const actual = triageFeedbackOutputSchema.safeParse(input)
      // then
      expect(actual.success).toBe(expected)
    },
  )
}

test(
  [
    'given the envelope catalogue',
    'when resolving triageFeedbackOutput',
    'it should publish TriageFeedbackOutput',
  ].join(', '),
  () => {
    // given
    // when
    const actual = envelopeNamed('triageFeedbackOutput')
    // then
    expect(actual?.name).toBe('TriageFeedbackOutput')
  },
)

const ghIssueFields = {
  status: 'success',
  summary: 'opened an issue',
  artifacts: ['.pi-crust/data/sessions/abc/context_handoff/gh_issue.md'],
  notes_for_next_agent: '',
  facts: [],
  decisions: [],
  assumptions: [],
  unresolved: [],
  risks: [],
  objective_met: { met: true, evidence: 'gh issue create exited 0' },
  regress_to: { activity: '', because: '' },
  issue_url: 'https://github.com/losandes/pi-crust/issues/42',
  issue_number: 42,
  repo: 'losandes/pi-crust',
}

test(
  [
    'given typedefs/envelope::ghIssueOutputSchema',
    'when every field, including issue_url, issue_number and repo, is present',
    'it should parse',
  ].join(', '),
  () => {
    // given
    const envelope = { ...ghIssueFields }

    // when
    const actual = ghIssueOutputSchema.safeParse(envelope)

    // then
    expect(actual.success).toBe(true)
  },
)

test(
  [
    'given typedefs/envelope::ghIssueOutputSchema',
    'when issue_url is omitted',
    'it should fail to parse rather than default to an empty reference',
  ].join(', '),
  () => {
    // given
    const { issue_url: _issue_url, ...envelope } = ghIssueFields

    // when
    const actual = ghIssueOutputSchema.safeParse(envelope)

    // then
    expect(actual.success).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::ghIssueOutputSchema',
    'when issue_number is omitted',
    'it should fail to parse',
  ].join(', '),
  () => {
    // given
    const { issue_number: _issue_number, ...envelope } = ghIssueFields

    // when
    const actual = ghIssueOutputSchema.safeParse(envelope)

    // then
    expect(actual.success).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::ghIssueOutputSchema',
    'when repo is omitted',
    'it should fail to parse',
  ].join(', '),
  () => {
    // given
    const { repo: _repo, ...envelope } = ghIssueFields

    // when
    const actual = ghIssueOutputSchema.safeParse(envelope)

    // then
    expect(actual.success).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::questionSchema',
    'when a stored question still names the pre-rename `irreversible` field',
    'it should migrate it to beyond_this_run rather than fail to parse',
  ].join(', '),
  () => {
    // given — a trace written before the rename
    const legacy = {
      question: 'should this ship',
      consequential: true,
      irreversible: true,
      provisional_answer: 'yes',
    }

    // when
    const actual = questionSchema.parse(legacy)

    // then
    expect(actual.beyond_this_run).toBe(true)
    expect('irreversible' in actual).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::questionSchema',
    'when a question already carries beyond_this_run',
    'it should parse it unchanged, ignoring any stray irreversible field',
  ].join(', '),
  () => {
    // given
    const current = {
      question: 'should this ship',
      consequential: true,
      beyond_this_run: false,
      provisional_answer: 'yes',
    }

    // when
    const actual = questionSchema.parse(current)

    // then
    expect(actual.beyond_this_run).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::regressionOf',
    'when the envelope is undefined',
    'it should answer undefined, because there is nothing to have asked',
  ].join(', '),
  () => {
    // given
    // when
    const actual = regressionOf(undefined)

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given typedefs/envelope::regressionOf',
    'when the envelope does not parse as a context envelope at all',
    'it should answer undefined rather than throw',
  ].join(', '),
  () => {
    // given
    const notAContextEnvelope = {
      status: 'success',
    } as unknown as TEnvelopeBase

    // when
    const actual = regressionOf(notAContextEnvelope)

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given typedefs/envelope::regressionOf',
    'when the envelope asked to regress to a named stage',
    'it should return that request',
  ].join(', '),
  () => {
    // given
    const envelope = {
      status: 'success',
      summary: 'poc disproved the architecture',
      artifacts: [],
      notes_for_next_agent: '',
      facts: [],
      decisions: [],
      assumptions: [],
      unresolved: [],
      risks: [],
      objective_met: { met: true, evidence: 'checked' },
      regress_to: { activity: 'conceptualize', because: 'measured, see facts' },
    } as unknown as TEnvelopeBase

    // when
    const actual = regressionOf(envelope)

    // then
    expect(actual).toEqual({
      activity: 'conceptualize',
      because: 'measured, see facts',
    })
  },
)

test(
  [
    'given typedefs/envelope::envelopeNamed',
    'when an Activity names a spec that is published',
    'it should find it in the catalogue',
  ].join(', '),
  () => {
    // given
    // when
    const actual = envelopeNamed('buildOutput')

    // then
    expect(actual).toBe(buildOutput)
  },
)

test(
  [
    'given typedefs/envelope::envelopeNamed',
    'when nothing publishes the named spec',
    'it should answer undefined',
  ].join(', '),
  () => {
    // given
    // when
    const actual = envelopeNamed('no-such-spec')

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given typedefs/envelope::envelopeAccepted',
    'when the spec is a review and it approved',
    'it should accept',
  ].join(', '),
  () => {
    // given
    const approved = { ...review, approved: true } as unknown as TEnvelopeBase

    // when
    const actual = envelopeAccepted(reviewOutput, approved)

    // then
    expect(actual).toBe(true)
  },
)

test(
  [
    'given typedefs/envelope::envelopeAccepted',
    'when the spec is a review and it did not approve',
    'it should reject, regardless of status',
  ].join(', '),
  () => {
    // given
    // when
    const actual = envelopeAccepted(reviewOutput, review)

    // then
    expect(actual).toBe(false)
  },
)

test(
  [
    'given typedefs/envelope::envelopeAccepted',
    'when the spec is not a review',
    'it should accept exactly when status is success',
  ].join(', '),
  () => {
    // given
    // when
    const actual = envelopeAccepted(buildOutput, build)

    // then
    expect(actual).toBe(true)
  },
)

test(
  [
    'given typedefs/envelope::narrowEnvelope',
    'when the envelope is undefined',
    'it should answer undefined rather than call the schema at all',
  ].join(', '),
  () => {
    // given
    // when
    const actual = narrowEnvelope(reviewOutput, undefined)

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given typedefs/envelope::envelopeJudges',
    'when the spec is the review contract',
    'it should say it rules on somebody else\u2019s change',
  ].join(', '),
  () => {
    // given
    // when
    const actual = envelopeJudges(reviewOutput)

    // then
    expect(actual).toBe(true)
  },
)

test(
  [
    'given typedefs/envelope::envelopeJudges',
    'when the spec is not the review contract',
    'it should say it does not',
  ].join(', '),
  () => {
    // given
    // when
    const actual = envelopeJudges(buildOutput)

    // then
    expect(actual).toBe(false)
  },
)
