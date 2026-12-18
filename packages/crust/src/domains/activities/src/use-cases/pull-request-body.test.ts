import { expect, test } from 'bun:test'
import type {
  TActivityRunState,
  TEnvelopeRecord,
  TRunState,
} from '../../../../lib/contracts'
import type { TBodyFacts } from './pull-request-body'
import {
  activitiesSection,
  agentProse,
  composedBody,
  ISSUE_LINK_LIMIT,
  issueLine,
  issueRefs,
  titleWithIssues,
} from './pull-request-body'

const activityRun = (
  overrides: Readonly<Partial<TActivityRunState>> = {},
): TActivityRunState => ({
  seq: 1,
  activity_run_id: 'id_1',
  name: 'build',
  kind: 'agent',
  owner: 'build',
  description: '',
  status: 'success',
  error: undefined,
  started_at: undefined,
  ended_at: undefined,
  gates: [],
  logs: [],
  ...overrides,
})

const envelope = (
  overrides: Readonly<Partial<TEnvelopeRecord>> = {},
): TEnvelopeRecord => ({
  activityRun: 'build',
  agent: 'build',
  output_type: 'BuildOutput',
  valid: true,
  payload: {},
  ...overrides,
})

const aState = (overrides: Readonly<Partial<TRunState>> = {}): TRunState => ({
  run_id: 'aaaa1111',
  lifecycle: 'sdlc',
  name: '',
  request: '',
  status: 'success',
  stopped: undefined,
  ended: undefined,
  engineer: 'tester',
  started_at: undefined,
  ended_at: undefined,
  tokens: 0,
  cost: 0,
  activityRuns: [],
  completed: [],
  resume_from: undefined,
  resumable: false,
  failed_gates: [],
  warnings: [],
  envelopes: [],
  ...overrides,
})

const aFacts = (overrides: Readonly<Partial<TBodyFacts>> = {}): TBodyFacts => ({
  runId: 'aaaa1111',
  prompt: '',
  state: undefined,
  composedBy: 'gh-pull-request',
  ...overrides,
})

// ── issue linking ────────────────────────────────────────────────────────

test(
  [
    'given pull-request-body::issueRefs',
    'when the prompt names one issue',
    'it should return that number',
  ].join(', '),
  () => {
    // given
    const facts = aFacts({ prompt: 'fix the thing, closes #54' })

    // when
    const actual = issueRefs(facts)

    // then
    expect(actual).toEqual([54])
  },
)

test(
  [
    'given pull-request-body::issueRefs',
    'when an envelope carries a positive integer issue_number',
    'it should include it',
  ].join(', '),
  () => {
    // given
    const state = aState({
      envelopes: [
        envelope({ activityRun: 'gh-issue', payload: { issue_number: 61 } }),
      ],
    })
    const facts = aFacts({ prompt: 'ship it', state })

    // when
    const actual = issueRefs(facts)

    // then
    expect(actual).toEqual([61])
  },
)

test(
  [
    'given pull-request-body::issueRefs',
    'when a github issue URL appears in the request',
    'it should extract the number',
  ].join(', '),
  () => {
    // given
    const state = aState({
      request: 'see https://github.com/acme/widget/issues/7',
    })
    const facts = aFacts({ state })

    // when
    const actual = issueRefs(facts)

    // then
    expect(actual).toEqual([7])
  },
)

test(
  [
    'given pull-request-body::issueRefs',
    'when different issues are named across the prompt, the request and an envelope',
    'it should return all of them, ascending and deduplicated',
  ].join(', '),
  () => {
    // given
    const state = aState({
      request: 'also touches #7',
      envelopes: [
        envelope({ activityRun: 'gh-issue', payload: { issue_number: 61 } }),
      ],
    })
    const facts = aFacts({ prompt: 'closes #54, see #7', state })

    // when
    const actual = issueRefs(facts)

    // then
    expect(actual).toEqual([7, 54, 61])
  },
)

test(
  [
    'given pull-request-body::issueLine',
    'when 1 to 3 issues are referenced',
    'it should repeat the closing keyword per issue',
  ].join(', '),
  () => {
    // given
    // when
    const actual = issueLine([54, 55])

    // then
    expect(actual).toEqual('closes #54, closes #55')
  },
)

test(
  [
    'given pull-request-body::issueLine',
    'when more than 3 issues are referenced',
    'it should use a plain reference line with no closing keyword',
  ].join(', '),
  () => {
    // given
    const refs = [1, 2, 3, 4]
    expect(refs.length).toBeGreaterThan(ISSUE_LINK_LIMIT)

    // when
    const actual = issueLine(refs)

    // then
    expect(actual).toEqual('Refs #1, #2, #3, #4')
    expect(actual).not.toMatch(/closes/)
  },
)

test(
  [
    'given pull-request-body::issueLine',
    'when no issue is referenced',
    'it should return an empty string',
  ].join(', '),
  () => {
    // given
    // when
    const actual = issueLine([])

    // then
    expect(actual).toEqual('')
  },
)

test(
  [
    'given pull-request-body::titleWithIssues',
    'when the suffix fits under 72 characters',
    'it should append it',
  ].join(', '),
  () => {
    // given
    // when
    const actual = titleWithIssues('Ship the feature', [54])

    // then
    expect(actual).toEqual('Ship the feature (#54)')
  },
)

test(
  [
    'given pull-request-body::titleWithIssues',
    'when the title plus suffix would exceed 72 characters',
    'it should truncate the base title, not the suffix',
  ].join(', '),
  () => {
    // given
    const longTitle = 'A'.repeat(70)

    // when
    const actual = titleWithIssues(longTitle, [54])

    // then
    expect(actual.length).toBeLessThanOrEqual(72)
    expect(actual).toMatch(/\(#54\)$/)
  },
)

test(
  [
    'given pull-request-body::titleWithIssues',
    'when more than 3 issues are referenced',
    'it should add no suffix',
  ].join(', '),
  () => {
    // given
    // when
    const actual = titleWithIssues('Ship the feature', [1, 2, 3, 4])

    // then
    expect(actual).toEqual('Ship the feature')
  },
)

test(
  [
    'given pull-request-body::titleWithIssues',
    'when the title already names every reference',
    'it should not add a second suffix',
  ].join(', '),
  () => {
    // given
    // when
    const actual = titleWithIssues('Ship the feature (#54)', [54])

    // then
    expect(actual).toEqual('Ship the feature (#54)')
  },
)

// ── '## Activities' ──────────────────────────────────────────────────────

test(
  [
    'given pull-request-body::activitiesSection',
    'when an Activity has an envelope with a summary and a ledger',
    'it should render one line with its status and summary and nothing from the ledger',
  ].join(', '),
  () => {
    // given
    const state = aState({
      activityRuns: [
        activityRun({
          gates: [
            {
              gate: 'checks',
              activityRun: 'build',
              passed: true,
              violations: [],
              checks: [],
            },
          ],
        }),
      ],
      envelopes: [
        envelope({
          payload: {
            summary: 'Implemented the thing.',
            decisions: [{ decision: 'Used a map', rationale: 'fast lookup' }],
          },
        }),
      ],
    })
    const facts = aFacts({ state })

    // when
    const actual = activitiesSection(facts)

    // then
    expect(actual).toEqual(
      ['## Activities', '', '- build (success): Implemented the thing.'].join(
        '\n',
      ),
    )
  },
)

test(
  [
    'given pull-request-body::activitiesSection',
    'when an Activity has no envelope recorded',
    'it should render its name and status without inventing a summary',
  ].join(', '),
  () => {
    // given
    const state = aState({ activityRuns: [activityRun()] })
    const facts = aFacts({ state })

    // when
    const actual = activitiesSection(facts)

    // then
    expect(actual).toContain('- build (success)')
    expect(actual).not.toContain('- build (success):')
  },
)

test(
  [
    'given pull-request-body::activitiesSection',
    'when an Activity has a failed gate',
    'it should name the failed gate on that line',
  ].join(', '),
  () => {
    // given
    const state = aState({
      activityRuns: [
        activityRun({
          status: 'fail',
          gates: [
            {
              gate: 'tasks',
              activityRun: 'build',
              passed: false,
              violations: ['task lint failed'],
              checks: [],
            },
            {
              gate: 'json_parses',
              activityRun: 'build',
              passed: true,
              violations: [],
              checks: [],
            },
          ],
        }),
      ],
      envelopes: [envelope({ payload: { summary: 'Tried.' } })],
    })
    const facts = aFacts({ state })

    // when
    const actual = activitiesSection(facts)

    // then
    expect(actual).toContain('- build (fail): Tried. Failed gates: tasks.')
  },
)

test(
  [
    'given pull-request-body::activitiesSection',
    "when an envelope's summary is not a string",
    'it should render the line without a summary rather than throw',
  ].join(', '),
  () => {
    // given
    const state = aState({
      activityRuns: [activityRun()],
      envelopes: [envelope({ payload: { summary: 42 } })],
    })
    const facts = aFacts({ state })

    // when
    const actual = () => activitiesSection(facts)

    // then
    expect(actual).not.toThrow()
    expect(actual()).toContain('- build (success)')
  },
)

test(
  [
    'given pull-request-body::activitiesSection',
    'when the composing Activity itself appears in the run state',
    'it should exclude that Activity',
  ].join(', '),
  () => {
    // given
    const state = aState({
      activityRuns: [
        activityRun({ name: 'gh-pull-request' }),
        activityRun({ name: 'build', seq: 0 }),
      ],
    })
    const facts = aFacts({ state, composedBy: 'gh-pull-request' })

    // when
    const actual = activitiesSection(facts)

    // then
    expect(actual).not.toContain('gh-pull-request')
    expect(actual).toContain('- build (success)')
  },
)

test(
  [
    'given pull-request-body::activitiesSection',
    'when the run has no activity runs',
    'it should render nothing',
  ].join(', '),
  () => {
    // given
    const facts = aFacts({ state: aState() })

    // when
    const actual = activitiesSection(facts)

    // then
    expect(actual).toEqual('')
  },
)

// ── body assembly ────────────────────────────────────────────────────────

test(
  [
    'given pull-request-body::agentProse',
    "when the agent's body carries its own issue line and a '## Checks' section",
    'it should discard both',
  ].join(', '),
  () => {
    // given
    const body = [
      '## What changed',
      '',
      'closes #54',
      '',
      'Did the thing.',
      '',
      '## Checks',
      '',
      '- [x] made something up',
      '',
      '## Out of scope',
      '',
      'Nothing.',
    ].join('\n')

    // when
    const actual = agentProse(body)

    // then
    expect(actual).not.toMatch(/closes #54/)
    expect(actual).not.toContain('## Checks')
    expect(actual).not.toContain('made something up')
    expect(actual).toContain('## Out of scope')
    expect(actual).toContain('Did the thing.')
  },
)

test(
  [
    'given pull-request-body::agentProse',
    "when the agent's own '## Checks' section carries a nested '###' subheading",
    'it should remove the subheading along with the section that owns it',
  ].join(', '),
  () => {
    // given
    const body = [
      '## What changed',
      '',
      'Did the thing.',
      '',
      '## Checks',
      '',
      '### Lint',
      '',
      '- [x] made this up',
      '',
      '## Out of scope',
      '',
      'Nothing.',
    ].join('\n')

    // when
    const actual = agentProse(body)

    // then
    expect(actual).not.toContain('### Lint')
    expect(actual).not.toContain('made this up')
    expect(actual).toContain('## Out of scope')
    expect(actual).toContain('Did the thing.')
  },
)

test(
  [
    'given pull-request-body::composedBody',
    "when the agent's body has an '## Out of scope' heading",
    'it should insert the Activities section immediately before it',
  ].join(', '),
  () => {
    // given
    const body = [
      '## What changed',
      '',
      'Did the thing.',
      '',
      '## Out of scope',
      '',
      'Nothing.',
    ].join('\n')
    const state = aState({ activityRuns: [activityRun()] })
    const facts = aFacts({ prompt: 'closes #54', state })

    // when
    const actual = composedBody(body, facts)

    // then
    const activitiesIndex = actual.indexOf('## Activities')
    const outOfScopeIndex = actual.indexOf('## Out of scope')
    expect(actual.startsWith('closes #54')).toBe(true)
    expect(activitiesIndex).toBeGreaterThan(0)
    expect(outOfScopeIndex).toBeGreaterThan(activitiesIndex)
    expect(actual).not.toContain('## Checks')
  },
)

test(
  [
    'given pull-request-body::composedBody',
    "when the agent's body has no '## Out of scope' heading",
    'it should append the Activities section at the end',
  ].join(', '),
  () => {
    // given
    const body = ['## What changed', '', 'Did the thing.'].join('\n')
    const facts = aFacts({ state: aState({ activityRuns: [activityRun()] }) })

    // when
    const actual = composedBody(body, facts)

    // then
    const changedIndex = actual.indexOf('Did the thing.')
    const activitiesIndex = actual.indexOf('## Activities')
    expect(activitiesIndex).toBeGreaterThan(changedIndex)
  },
)

test(
  [
    'given pull-request-body::composedBody',
    'when no issue is referenced',
    'it should add no issue line',
  ].join(', '),
  () => {
    // given
    const body = '## What changed\n\nDid the thing.'
    const facts = aFacts()

    // when
    const actual = composedBody(body, facts)

    // then
    expect(actual.startsWith('## What changed')).toBe(true)
  },
)

for (const valid of [true, false]) {
  test(
    [
      'given an issue referenced only by an import',
      `when linking a valid=${valid} envelope`,
      'it should link exactly the imported issue from a valid record',
    ].join(', '),
    () => {
      // given
      const state = aState({
        envelopes: [
          envelope({
            valid,
            output_type: 'ImportOutput',
            payload: {
              status: 'success',
              sources: [{ kind: 'github-issue', number: 212 }],
            },
          }),
        ],
      })
      // when
      const refs = issueRefs(aFacts({ state }))
      // then
      expect(refs).toEqual(valid ? [212] : [])
      expect(issueLine(refs)).toBe(issueLine(valid ? [212] : []))
    },
  )
}
