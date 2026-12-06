import { expect, test } from 'bun:test'
import type { TRun } from '../../../../lib/contracts'
import { envelopeNamed, violationsOf } from '../../../../lib/contracts'
import { triageSupported } from './triage-feedback-gates'

const finding = {
  id: 'F1',
  author: 'reviewer',
  location:
    'review thread src/x.ts:1 https://github.com/example/project/pull/1#discussion_r1',
  claim: 'The changed operation loses data',
  disposition: 'valid-in-scope',
  evidence: 'src/x.ts:1 demonstrates the loss in the changed operation',
  remedy: 'none',
  remedy_evidence: '',
  criteria: ['SC1'],
}
const consistent = {
  status: 'success',
  summary: 'One verified finding',
  artifacts: [],
  notes_for_next_agent: 'Plan SC1 only',
  facts: [],
  decisions: [],
  assumptions: [],
  unresolved: [],
  risks: [],
  objective_met: { met: true, evidence: 'src/x.ts:1' },
  regress_to: { activity: '', because: '' },
  outcome: 'No data is lost',
  success_criteria: ['The operation preserves the data (from F1)'],
  out_of_scope: [],
  constraints: [],
  pull_request: {
    url: 'https://github.com/example/project/pull/1',
    head_branch: 'reviewed',
    checked_commit: 'abc123',
  },
  findings: [finding],
}
const items = [
  'pull_request',
  'finding ids',
  'sources',
  'evidence',
  'remedies',
  'criteria tracing',
  'criteria coverage',
  'valid in scope',
  'open questions',
]
const run = {} as TRun
const parse = (input: unknown) => {
  const spec = envelopeNamed('triageFeedbackOutput')
  if (spec === undefined)
    throw new Error('triageFeedbackOutput must be published')
  return spec.schema.parse(input)
}

test(
  [
    'given a consistent triage',
    'when checking its support',
    'it should pass all nine checks in order',
  ].join(', '),
  () => {
    // given
    const envelope = parse(consistent)
    // when
    const actual = triageSupported.check(envelope, run, [])
    // then
    expect(actual.checks.map((check) => check.item)).toEqual(items)
    expect(violationsOf(actual)).toEqual([])
  },
)

for (const { item, change, offender } of [
  {
    item: 'pull_request',
    change: { pull_request: { ...consistent.pull_request, url: ' ' } },
    offender: 'pull_request',
  },
  {
    item: 'finding ids',
    change: { findings: [finding, { ...finding }] },
    offender: 'F1',
  },
  {
    item: 'sources',
    change: { findings: [{ ...finding, author: ' ' }] },
    offender: 'F1',
  },
  {
    item: 'evidence',
    change: { findings: [{ ...finding, evidence: ' ' }] },
    offender: 'F1',
  },
  {
    item: 'remedies',
    change: { findings: [{ ...finding, remedy: 'rejected' }] },
    offender: 'F1',
  },
  {
    item: 'criteria tracing',
    change: {
      findings: [finding, { ...finding, id: 'F2', disposition: 'wrong' }],
    },
    offender: 'F2',
  },
  {
    item: 'criteria coverage',
    change: {
      success_criteria: [
        ...consistent.success_criteria,
        'Another condition (from F1)',
      ],
    },
    offender: 'SC2',
  },
  {
    item: 'valid in scope',
    change: { findings: [], success_criteria: [] },
    offender: 'no finding is valid-in-scope',
  },
  {
    item: 'open questions',
    change: {
      findings: [
        finding,
        { ...finding, id: 'F2', disposition: 'ambiguous', criteria: [] },
      ],
    },
    offender: 'F2',
  },
]) {
  test(
    [
      `given a triage breaking only ${item}`,
      'when checking its support',
      'it should name that check and the offending claim',
    ].join(', '),
    () => {
      // given
      const envelope = parse({ ...consistent, ...change })
      // when
      const actual = triageSupported.check(envelope, run, [])
      // then
      expect(actual.checks.map((check) => check.item)).toEqual(items)
      expect(
        actual.checks.filter((check) => !check.ok).map((check) => check.item),
      ).toEqual([item])
      expect(violationsOf(actual)[0]).toContain(offender)
    },
  )
}

for (const criteria of [[], ['SC0'], ['SC01'], ['SC2'], ['SC1', 'wrong']]) {
  test(
    [
      'given an in-scope finding',
      `when its criterion references are ${JSON.stringify(criteria)}`,
      'it should refuse missing or malformed tracing',
    ].join(', '),
    () => {
      // given
      const envelope = parse({
        ...consistent,
        findings: [{ ...finding, criteria }],
      })
      // when
      const actual = triageSupported.check(envelope, run, [])
      // then
      expect(
        actual.checks.find((check) => check.item === 'criteria tracing')?.ok,
      ).toBe(false)
      expect(violationsOf(actual).join(' ')).toContain('F1')
    },
  )
}

test(
  [
    'given a blank finding id and an ambiguous finding with a question',
    'when checking support',
    'it should identify the blank id while accepting the question',
  ].join(', '),
  () => {
    // given
    const envelope = parse({
      ...consistent,
      findings: [
        finding,
        { ...finding, id: '', disposition: 'ambiguous', criteria: [] },
      ],
      unresolved: [
        {
          question: 'Which operation?',
          consequential: false,
          beyond_this_run: false,
          provisional_answer: 'Set aside; derive no work',
        },
      ],
    })
    // when
    const actual = triageSupported.check(envelope, run, [])
    // then
    expect(violationsOf(actual)).toEqual(['finding ids: (blank id)'])
  },
)
