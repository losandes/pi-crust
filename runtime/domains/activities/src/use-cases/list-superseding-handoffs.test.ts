import { expect, test } from 'bun:test'
import {
  activityConfigSchema,
  importOutput,
  type TActivityConfig,
  type TUpstream,
} from '../../../../lib/contracts'
import type { THandoffWrite } from '../../../trace'
import { listSupersedingHandoffs } from './list-superseding-handoffs'

const activity = (name: string, file = `${name}.md`, extra = {}) =>
  activityConfigSchema.parse({
    name,
    prompts: '.',
    writes: [`{handoff}/${file}`],
    ...extra,
  })
const identify = activity('identify')
const triage = activity('triage-feedback', 'identify.md')
const plan = activity('plan')
const operator = { name: 'operator', writes: ['{handoff}/plan.md'] }
const write = (
  owner: string,
  file = `${owner}.md`,
  extra: Partial<THandoffWrite> = {},
): THandoffWrite => ({
  activityRunId: owner,
  run: owner,
  kind: 'agent',
  owner,
  written: [file],
  undone: [],
  ...extra,
})
const id = write('identify')
const feedback = write('triage-feedback', 'identify.md')
const undo = { ...feedback, written: [], undone: ['identify.md'] }
const imported = write('pi-crust', 'identify.md', {
  activityRunId: 'import',
  run: 'import',
  kind: 'code',
})
const history = (names: readonly string[]): readonly TUpstream[] =>
  names.map((name) => ({
    activity: name,
    envelope: {
      status: 'success',
      summary: '',
      artifacts: [],
      notes_for_next_agent: '',
    },
  }))
const importHistory = (
  status: 'imported' | 'present',
): readonly TUpstream[] => [
  {
    activity: 'import',
    envelope: importOutput.schema.parse({
      status: 'success',
      summary: '',
      artifacts: [],
      notes_for_next_agent: '',
      sources: [{ kind: 'github-issue' }],
      documents: [
        {
          activity: 'triage-feedback',
          document: '.handoff/identify.md',
          status,
          address: '',
          versions: [],
          appended: [],
        },
      ],
    }),
  },
]
const idLine = '- identify: .handoff/identify.md'
const triageLine = '- triage-feedback: .handoff/identify.md'
const planLine = '- plan: .handoff/plan.md'
type TCase = Readonly<{
  name: string
  activities?: readonly TActivityConfig[]
  recorded?: readonly THandoffWrite[]
  files?: readonly string[]
  history?: readonly TUpstream[]
  planners?: readonly (typeof operator)[]
  expected: string
}>
const cases: readonly TCase[] = [
  {
    name: 'one writer',
    activities: [identify],
    recorded: [id],
    files: ['identify.md'],
    expected: idLine,
  },
  {
    name: 'review before diagnose and plan in registry',
    activities: [
      activity('code-review', 'code_review.md', { output: 'reviewOutput' }),
      activity('diagnose', 'diagnosis.md'),
      plan,
    ],
    recorded: [
      write('diagnose', 'diagnosis.md'),
      write('plan'),
      write('code-review', 'code_review.md'),
    ],
    files: ['diagnosis.md', 'plan.md', 'code_review.md'],
    expected: `- diagnose: .handoff/diagnosis.md\n${planLine}`,
  },
  {
    name: 'build declares no document',
    activities: [activity('build', '', { writes: ['*'] }), plan],
    recorded: [write('plan'), write('build', 'notes.md')],
    files: ['plan.md'],
    expected: planLine,
  },
  {
    name: 'registry entries without files',
    activities: [identify, activity('scout'), activity('diagnose'), plan],
    recorded: [id],
    files: ['identify.md'],
    expected: idLine,
  },
  {
    name: 'missing document',
    activities: [identify],
    recorded: [id],
    expected: '(none)',
  },
  { name: 'empty registry', expected: '(none)' },
  {
    name: 'current activity excluded',
    activities: [
      activity('gh-issue', 'gh_issue.md', { succession: 'supersedes' }),
    ],
    recorded: [write('gh-issue', 'gh_issue.md')],
    files: ['gh_issue.md'],
    expected: '(none)',
  },
  {
    name: 'numbered run',
    activities: [plan],
    recorded: [
      write('plan', 'plan.md', { activityRunId: 'plan_2', run: 'plan_2' }),
    ],
    files: ['plan.md'],
    expected: planLine,
  },
  {
    name: 'revise run',
    activities: [plan],
    recorded: [
      write('plan', 'plan.md', {
        activityRunId: 'revise-plan',
        run: 'revise-plan',
      }),
    ],
    files: ['plan.md'],
    expected: planLine,
  },
  ...[
    { name: 'triage alone', recorded: [feedback], expected: triageLine },
    { name: 'identify alone', recorded: [id], expected: idLine },
    { name: 'last writer', recorded: [id, feedback], expected: triageLine },
    {
      name: 'restored modification',
      recorded: [id, feedback, undo],
      expected: idLine,
    },
    {
      name: 'restored then rewritten',
      recorded: [
        id,
        feedback,
        undo,
        write('identify', 'identify.md', {
          activityRunId: 'identify_2',
          run: 'identify_2',
        }),
      ],
      history: history(['identify', 'triage-feedback']),
      expected: idLine,
    },
    {
      name: 'recreated in turn',
      recorded: [
        id,
        feedback,
        write('identify', 'identify.md', {
          activityRunId: 'identify_2',
          run: 'identify_2',
        }),
      ],
      history: history(['identify', 'triage-feedback']),
      expected: idLine,
    },
    {
      name: 'original creator rewrites recreation',
      recorded: [
        id,
        feedback,
        write('identify', 'identify.md', {
          activityRunId: 'identify_3',
          run: 'identify_3',
        }),
      ],
      history: history(['identify', 'triage-feedback']),
      expected: idLine,
    },
    {
      name: 'restoration on another run cancels nothing',
      recorded: [id, feedback, { ...undo, activityRunId: 'other' }],
      expected: triageLine,
    },
    {
      name: 'only nearest matching write is cancelled',
      recorded: [feedback, feedback, undo],
      expected: triageLine,
    },
    {
      name: 'repeated restoration targets the same nearest earlier write',
      recorded: [feedback, id, feedback, undo, undo],
      expected: idLine,
    },
    {
      name: 'restoration before write cancels nothing',
      recorded: [undo, feedback],
      expected: triageLine,
    },
    {
      name: 'history cannot override trace',
      recorded: [feedback],
      history: history(['identify']),
      expected: triageLine,
    },
    {
      name: 'history cannot choose fallback',
      recorded: [],
      history: history(['triage-feedback']),
      expected: idLine,
    },
    {
      name: 'unknown declarer falls back',
      recorded: [write('plan-readiness', 'identify.md')],
      expected: idLine,
    },
    {
      name: 'engineer is not an agent',
      recorded: [
        write('triage-feedback', 'identify.md', {
          kind: 'engineer',
          run: 'request',
        }),
      ],
      expected: idLine,
    },
    {
      name: 'nested path is distinct',
      recorded: [write('triage-feedback', 'nested/identify.md')],
      expected: idLine,
    },
  ].map((one) => ({
    ...one,
    activities: [identify, triage],
    files: ['identify.md'],
  })),
  ...[
    {
      name: 'planner alone',
      recorded: [write('operator', 'plan.md')],
      expected: '(none)',
    },
    {
      name: 'activity after planner',
      recorded: [write('operator', 'plan.md'), write('plan')],
      expected: planLine,
    },
    {
      name: 'planner after activity',
      recorded: [write('plan'), write('operator', 'plan.md')],
      expected: '(none)',
    },
  ].map((one) => ({
    ...one,
    activities: [plan],
    planners: [operator],
    files: ['plan.md'],
  })),
  {
    name: 'imported writer',
    activities: [identify, triage, plan],
    recorded: [imported, write('plan')],
    history: importHistory('imported'),
    files: ['identify.md', 'plan.md'],
    expected: `${triageLine}\n${planLine}`,
  },
  ...[
    { name: 'present import', history: importHistory('present') },
    { name: 'invalid import envelope', history: history(['import']) },
    { name: 'no import envelope', history: [] },
  ].map((one) => ({
    ...one,
    activities: [identify, triage, plan],
    recorded: [imported],
    files: ['identify.md'],
    expected: idLine,
  })),
  {
    name: 'custom activity',
    activities: [activity('threat-model')],
    recorded: [write('threat-model')],
    files: ['threat-model.md'],
    expected: '- threat-model: .handoff/threat-model.md',
  },
  {
    name: 'explicit annotation',
    activities: [
      activity('scout', 'scout_findings.md', { succession: 'annotates' }),
    ],
    recorded: [write('scout', 'scout_findings.md')],
    files: ['scout_findings.md'],
    expected: '(none)',
  },
  {
    name: 'implicit review annotation',
    activities: [activity('review', 'review.md', { output: 'reviewOutput' })],
    recorded: [write('review')],
    files: ['review.md'],
    expected: '(none)',
  },
  {
    name: 'explicit review supersedes',
    activities: [
      activity('review', 'review.md', {
        output: 'reviewOutput',
        succession: 'supersedes',
      }),
    ],
    recorded: [write('review')],
    files: ['review.md'],
    expected: '- review: .handoff/review.md',
  },
  {
    name: 'alias does not become label',
    activities: [activity('identify', 'identify.md', { aliases: ['id'] })],
    recorded: [id],
    files: ['identify.md'],
    expected: idLine,
  },
]

for (const scenario of cases) {
  test(
    [
      `given ${scenario.name}`,
      'when listing superseding handoffs',
      'it should return the attributed documents in registry order',
    ].join(', '),
    () => {
      // given
      const exists = (path: string) =>
        (scenario.files ?? []).some((file) => path === `/repo/.handoff/${file}`)
      // when
      const actual = listSupersedingHandoffs({ exists })({
        activities: scenario.activities ?? [],
        planners: scenario.planners ?? [],
        recorded: scenario.recorded ?? [],
        history: scenario.history ?? [],
        except: 'gh-issue',
        repoRoot: '/repo',
        handoffDir: '/repo/.handoff',
      })
      // then
      expect(actual).toBe(scenario.expected)
    },
  )
}

test(
  [
    'given a handoff directory outside the repository',
    'when listing a recorded handoff',
    'it should retain the absolute document path and check that absolute path',
  ].join(', '),
  () => {
    // given
    const checked: string[] = []
    // when
    const actual = listSupersedingHandoffs({
      exists: (path) => {
        // biome-ignore lint/plugin/no-array-mutation: recording the port argument is the test
        checked.push(path)
        return true
      },
    })({
      activities: [identify],
      planners: [],
      recorded: [id],
      history: [],
      except: 'gh-issue',
      repoRoot: '/repo',
      handoffDir: '/outside',
    })
    // then
    expect(actual).toBe('- identify: /outside/identify.md')
    expect(checked).toEqual(['/outside/identify.md'])
  },
)

test(
  [
    'given an existence port that throws',
    'when listing handoffs',
    'it should return none rather than throw',
  ].join(', '),
  () => {
    // given
    const exists = () => {
      throw new Error('unavailable')
    }
    // when
    const actual = listSupersedingHandoffs({ exists })({
      activities: [identify],
      planners: [],
      recorded: [],
      history: [],
      except: 'gh-issue',
      repoRoot: '/repo',
      handoffDir: '/repo/.handoff',
    })
    // then
    expect(actual).toBe('(none)')
  },
)
