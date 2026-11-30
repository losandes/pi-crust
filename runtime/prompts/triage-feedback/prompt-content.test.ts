import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FEEDBACK_DISPOSITIONS,
  FEEDBACK_REMEDIES,
  feedbackFindingSchema,
  triageFeedbackOutputSchema,
} from '../../lib/contracts/src/envelope'

const user = readFileSync(join(import.meta.dir, 'user.md'), 'utf8')
const system = readFileSync(join(import.meta.dir, 'system.md'), 'utf8')

for (const value of [...FEEDBACK_DISPOSITIONS, ...FEEDBACK_REMEDIES]) {
  test(
    [
      'given the triage procedure',
      `when teaching ${value}`,
      'it should name the contract value in backticks',
    ].join(', '),
    () => {
      // given
      // when
      const actual = user.includes(`\`${value}\``)
      // then
      expect(actual).toBe(true)
    },
  )
}

for (const literal of [
  'Cannot triage: GitHub access was refused',
  'Cannot triage: the request names more than one pull request',
  'Cannot triage: no pull request was identified',
  'Cannot triage: the pull request could not be read',
  'Cannot triage: the checkout is on',
  "Cannot triage: the checkout does not contain the pull request's head commit",
  'Cannot triage: the feedback could not be read completely',
  'No feedback item was valid and in scope',
  'A partial collection is never triaged',
  'totalCount',
  'Not read:',
  'Read completely:',
  'https://github.com/<owner>/<name>/pull/<number>',
  'gh auth status',
  'headRefName,headRefOid',
  '--abbrev-ref HEAD',
  'merge-base --is-ancestor',
  'gh pr diff <pull request url> --name-only',
  'reviewThreads(first: 100, after: $endCursor)',
  'pageInfo { hasNextPage endCursor }',
  'pulls/<number>/reviews',
  'issues/<number>/comments',
  'pulls/<number>/comments',
  '## Request',
  '## Outcome',
  '## Pull request',
  '## Success criteria',
  '## Out of scope',
  '## Constraints',
  '## Feedback',
]) {
  test(
    [
      'given the triage user prompt',
      `when checking the instruction ${literal}`,
      'it should preserve the collection and handoff contract',
    ].join(', '),
    () => {
      // given
      // when
      const actual = user.includes(literal)
      // then
      expect(actual).toBe(true)
    },
  )
}

test(
  [
    'given the triage report example',
    'when reading its fields',
    'it should teach the required keys in order and parse against the published schema',
  ].join(', '),
  () => {
    // given
    const report = user.split('## Report')[1] ?? ''
    const json = report.split('```json\n')[1]?.split('\n```')[0] ?? ''
    // when
    const actual = JSON.parse(json)
    // then
    expect(Object.keys(actual)).toEqual([
      'facts',
      'decisions',
      'assumptions',
      'unresolved',
      'risks',
      'regress_to',
      'objective_met',
      'status',
      'summary',
      'pull_request',
      'outcome',
      'success_criteria',
      'findings',
      'out_of_scope',
      'constraints',
      'artifacts',
      'notes_for_next_agent',
    ])
    expect(Object.keys(actual.findings[0])).toEqual(
      Object.keys(feedbackFindingSchema.shape),
    )
    expect(triageFeedbackOutputSchema.safeParse(actual).success).toBe(true)
  },
)

test(
  [
    'given the triage system prompt',
    'when reading its authority',
    'it should prohibit publication and GraphQL writes',
  ].join(', '),
  () => {
    // given
    // when
    const actual = system
    // then
    expect(actual).toMatch(/publish nothing/i)
    expect(actual).toContain('thread resolution')
    expect(actual).toContain('GraphQL mutation')
  },
)

for (const [name, text] of [
  ['user', user],
  ['system', system],
]) {
  test(
    [
      `given the shipped ${name} prompt`,
      'when checking standalone read-only instructions',
      'it should require no repository helpers or unsupported template syntax',
    ].join(', '),
    () => {
      // given
      const supplied =
        /\{\{(?:prompt|previous_envelope|context_handoff_dir|output_document|trust_stance)\}\}/g
      // when
      const unsupplied = (text ?? '').replace(supplied, '')
      // then
      expect(text).not.toMatch(/\bskills?\b/i)
      for (const forbidden of [
        '.claude/',
        'respond-to-pr-comments',
        'fetch-pr-comments',
        'attribution.sh',
        '--template',
        'gh repo view',
      ]) {
        expect(text).not.toContain(forbidden)
      }
      expect(text).not.toMatch(/(?:^|\s)-t(?:\s|$)/)
      expect(unsupplied).not.toContain('{{')
    },
  )
}

test(
  [
    'given triage and identify intake and report context instructions',
    'when extracting the shared spans',
    'it should preserve them byte for byte',
  ].join(', '),
  () => {
    // given
    const identify = readFileSync(
      join(import.meta.dir, '../identify/user.md'),
      'utf8',
    )
    const intake = (text: string) =>
      text.split('## Intake\n')[1]?.split('## Carry the request forward')[0]
    const context = (text: string) =>
      text.split('```json\n')[1]?.split('  "status":')[0]
    const tail = (text: string) =>
      text.split('The six context fields are REQUIRED')[1]
    // when
    const actual = [intake(user), context(user), tail(user)]
    // then
    expect(actual).toEqual([
      intake(identify),
      context(identify),
      tail(identify),
    ])
    expect(actual.every((span) => span !== undefined && span.length > 0)).toBe(
      true,
    )
  },
)
