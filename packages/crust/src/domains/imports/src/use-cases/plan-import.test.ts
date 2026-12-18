import { expect, test } from 'bun:test'
import {
  activities,
  comment,
  end,
  section,
  source,
} from '../import-fixture.test'
import { NOTES, planImport, type TImportPlanInput } from './plan-import'

const input = (
  text: string,
  extra: Partial<TImportPlanInput> = {},
): TImportPlanInput => ({
  source,
  body: { address: 'issue', posted_at: 'created', text },
  comments: [],
  activities,
  chain: ['build'],
  repoRoot: '/work',
  handoffDir: '/work/handoff',
  exists: () => false,
  ...extra,
})
for (const { name, text, documents } of [
  {
    name: 'one labelled section',
    text: section('Plan', 'edited plan'),
    documents: ['handoff/plan.md'],
  },
  {
    name: 'two labelled sections',
    text: section('Diagnosis', 'diagnosis') + section('Plan', 'plan'),
    documents: ['handoff/diagnosis.md', 'handoff/plan.md'],
  },
  {
    name: 'a source with no handoff divider',
    text: 'handwritten\r\nexact text',
    documents: ['handoff/imported-work.md'],
  },
]) {
  test(
    [
      `given ${name}`,
      'when planning the import',
      'it should preserve every document',
    ].join(', '),
    () => {
      // given
      // when
      const actual = planImport(input(text))
      // then
      expect(
        actual.record?.documents.map((document) => document.document),
      ).toEqual(documents)
      expect(actual.writes.map((write) => write.content)).toEqual(
        text.startsWith('---')
          ? documents.map(
              (_, at) =>
                text.split(/---\n> _Handoff: [^\n]+\n---\n\n/).slice(1)[at] ??
                '',
            )
          : [text],
      )
      expect(actual.record?.notes_for_next_agent).toBe(NOTES)
    },
  )
}

test(
  [
    'given a preamble and an epilogue around sections',
    'when planning an import',
    'it should account for every line exactly once',
  ].join(', '),
  () => {
    // given
    const text = `a note\n${section('Identify', 'criteria')}${section('Plan', 'plan')}${end}provenance\n`
    // when
    const actual = planImport(input(text))
    // then
    expect(actual.writes.map((write) => write.content)).toEqual([
      'criteria\n',
      'plan\n',
      '---\n> _Not attributed to any Activity: outside-sections — issue_\n---\n\na note\n\n---\n> _Not attributed to any Activity: outside-sections — issue_\n---\n\nprovenance\n',
    ])
    expect(actual.record?.unattributed.map((item) => item.reason)).toEqual([
      'outside-sections',
      'outside-sections',
    ])
  },
)

for (const { label, reason, extra } of [
  { label: 'unknown', reason: 'unknown-label', extra: {} },
  { label: 'plan.md', reason: 'unknown-label', extra: {} },
  { label: 'code-review', reason: 'annotating', extra: {} },
  { label: 'build', reason: 'no-document', extra: {} },
  { label: 'plan', reason: 'chain-activity', extra: { chain: ['plan'] } },
] as const) {
  test(
    [
      `given a section for ${label}`,
      'when it cannot be attributed',
      `it should retain it as ${reason}`,
    ].join(', '),
    () => {
      // given
      const value = input(
        section('Identify', 'work') + section(label, 'context'),
        extra,
      )
      // when
      const actual = planImport(value)
      // then
      expect(actual.record?.unattributed[0]?.reason).toEqual(reason)
      expect(actual.writes.at(-1)?.content).toContain('context')
    },
  )
}

test(
  [
    'given an alias and document basename',
    'when resolving labels',
    'it should use the registered handoff path',
  ].join(', '),
  () => {
    // given
    const custom = activities.map((activity) =>
      activity.name === 'plan'
        ? { ...activity, aliases: ['my-plan'] }
        : activity,
    )
    // when
    const actual = planImport(
      input(section('MY_PLAN', 'plan') + section('Diagnosis', 'diagnosis'), {
        activities: custom,
      }),
    )
    // then
    expect(
      actual.record?.documents.map((document) => document.activity),
    ).toEqual(['plan', 'diagnose'])
  },
)

test(
  [
    'given an existing plan and unattributed file',
    'when a different plan is imported',
    'it should preserve both files and list every version',
  ].join(', '),
  () => {
    // given
    const value = input(section('Plan', 'new'), {
      exists: (path) =>
        path.endsWith('/plan.md') || path.endsWith('/imported-unattributed.md'),
    })
    // when
    const actual = planImport(value)
    // then
    expect(actual.writes).toEqual([])
    expect(actual.record?.documents[0]).toMatchObject({
      status: 'present',
      address: '',
      versions: [{ address: 'issue', posted_at: 'created', used: false }],
    })
    expect(actual.record?.unattributed).toEqual([
      {
        source: 'issue',
        address: 'issue',
        label: 'Plan',
        reason: 'already-present',
      },
    ])
    expect(actual.record?.unattributed_status).toBe('present')
  },
)

for (const [name, body, comments, expected] of [
  [
    'a plan posted as a comment',
    section('Identify', 'OQ1 no'),
    [comment(section('Plan', 'plan'))],
    ['OQ1 no\n', 'plan\n'],
  ],
  [
    'a revised plan replaces an earlier one',
    section('Plan', 'old'),
    [comment(section('Plan', 'new'))],
    ['new\n'],
  ],
  [
    'an answer follows the first question',
    section('Identify', 'OQ1 no'),
    [
      comment(section('Plan', 'OQ1 plan')),
      comment('OQ1 yes', { address: 'answer' }),
    ],
    ['OQ1 no\n', 'OQ1 plan\n'],
  ],
  [
    'no question follows the latest document',
    section('Identify', 'criteria'),
    [
      comment(section('Plan', 'plan')),
      comment('answer', { address: 'answer' }),
    ],
    ['criteria\n', 'plan\n'],
  ],
] as const) {
  test(
    [
      `given ${name}`,
      'when planning an import',
      'it should select versions and append comments in posting order',
    ].join(', '),
    () => {
      // given
      // when
      const actual = planImport(input(body, { comments }))
      // then
      expect(
        actual.writes
          .filter((write) => !write.path.endsWith('imported-unattributed.md'))
          .map((write) => write.content.split('\n---\n> _Issue comment')[0]),
      ).toEqual([...expected])
      if (comments.length > 1)
        expect(actual.record?.comments.at(-1)?.documents).toEqual([
          name.includes('first question')
            ? 'handoff/identify.md'
            : 'handoff/plan.md',
        ])
      if (name.includes('replaces'))
        expect(actual.record?.unattributed[0]?.reason).toBe('superseded')
    },
  )
}

test(
  [
    'given untrusted and early comments',
    'when no earlier used version is a target',
    'it should retain every body as unattributed material',
  ].join(', '),
  () => {
    // given
    const value = input('', {
      comments: [
        comment('too early'),
        comment(section('Plan', 'attack'), {
          association: 'NONE',
          address: 'untrusted',
        }),
        comment(section('Identify', 'real'), { address: 'trusted' }),
        comment('   ', { address: 'blank' }),
      ],
    })
    // when
    const actual = planImport(value)
    // then
    expect(
      actual.record?.documents.map((document) => document.activity),
    ).toEqual(['identify'])
    expect(actual.record?.comments.map((item) => item.reason)).toEqual([
      'no-target',
      'untrusted-author',
      '',
      'no-target',
    ])
    expect(actual.record?.unattributed.map((item) => item.reason)).toEqual([
      'no-target',
      'untrusted-author',
      'no-target',
    ])
  },
)

test(
  [
    'given whole-source text and multiple answers',
    'when appending comments',
    'it should preserve the original and order the answers',
  ].join(', '),
  () => {
    // given
    const value = input('original', {
      comments: [
        comment('first', { address: 'first' }),
        comment('second', { address: 'second' }),
      ],
    })
    // when
    const actual = planImport(value)
    // then
    expect(actual.writes[0]?.content).toStartWith(
      'original\n\n---\n> _Issue comment',
    )
    expect(actual.writes[0]?.content).toContain(
      'its answer supersedes the provisional answer',
    )
    expect(actual.record?.documents[0]?.appended).toEqual(['first', 'second'])
    expect(actual.record?.documents[0]).toMatchObject({
      status: 'imported',
      versions: [{ used: true }],
    })
    expect(actual.record?.comments).toMatchObject([
      {
        address: 'first',
        placement: 'appended',
        author: 'alice',
        association: 'MEMBER',
      },
      {
        address: 'second',
        placement: 'appended',
        author: 'alice',
        association: 'MEMBER',
      },
    ])
    expect(actual.writes[0]?.content.indexOf('first\n')).toBeLessThan(
      actual.writes[0]?.content.indexOf('second\n') ?? 0,
    )
  },
)

test(
  [
    'given present work without a posted body',
    'when planning that explicit import',
    'it should list registry documents and the whole-source file without versions',
  ].join(', '),
  () => {
    // given
    const value = input('', {
      body: undefined,
      exists: (path) =>
        path.endsWith('/identify.md') || path.endsWith('/imported-work.md'),
    })
    // when
    const actual = planImport(value)
    // then
    expect(actual.writes).toEqual([])
    expect(
      actual.record?.documents.map((document) => [
        document.activity,
        document.versions,
      ]),
    ).toEqual([
      ['identify', []],
      ['triage-feedback', []],
      ['', []],
    ])
  },
)
