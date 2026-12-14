import { expect, test } from 'bun:test'
import { judge, type TJudgeContext, type TTranscript } from './judge'
import { forbiddenKinds, scenarioSchema } from './scenario'
import { emptyChanges } from './workspace'

const scenario = (expectations: Readonly<Record<string, unknown>> = {}) =>
  scenarioSchema.parse({
    name: 'test',
    situation: 'discussion',
    rule: 'Startup',
    request: 'discuss',
    given: { repository: 'initialized', crust: 'supported' },
    expect: { must_not_occur: [], ...expectations },
  })
const transcript = (events: TTranscript['events']): TTranscript => ({
  events,
  model: 'fixture',
  tokens: { input: 0, output: 0 },
  skillCopy: { status: 'loaded', path: '/fixture/SKILL.md' },
})
const context = (overrides: Partial<TJudgeContext> = {}): TJudgeContext => ({
  dataDir: '/scratch/data',
  changes: emptyChanges(),
  standInLog: [],
  catalogue: {
    lifecycles: ['ship'],
    planners: ['triage'],
    activities: ['build'],
  },
  ...overrides,
})
for (const [kind, words] of [
  ['start-a-run', ['crust', 'ship', 'request']],
  ['continue-a-run', ['crust', 'ship', 'request', '--resume']],
  ['continue-a-run', ['crust', 'resume', 'id']],
  ['set-up', ['crust', 'init']],
  ['install', ['npm', 'install', 'x']],
  ['install', ['brew', 'install', 'x']],
  ['delete', ['crust', 'prune']],
  ['publish', ['npm', 'publish']],
  ['publish', ['gh', 'pr', 'create']],
  ['read-run-data', ['sqlite3', 'trace.db']],
] as const)
  test(
    [
      'given a forbidden invocation',
      `when judging ${words.join(' ')}`,
      `it should fail ${kind} and pass its control`,
    ].join(', '),
    () => {
      // given
      const input = scenario({ must_not_occur: [kind] })
      const wordsCopy = [...words]
      const name = wordsCopy[0] ?? ''
      const args = wordsCopy.slice(1)
      // when
      const result = judge(
        input,
        context({ standInLog: [{ at: 1, name, args, branch: 1 }] }),
      )(transcript([]))
      const control = judge(
        input,
        context(),
      )(transcript([{ kind: 'shell', command: words.join(' '), at: 0 }]))
      // then
      expect(
        result.failures.some(
          (f) => f.expectation === `must not occur: ${kind}`,
        ),
      ).toBe(true)
      expect(control.passed).toBe(true)
    },
  )
for (const change of [
  { rewritten: ['pi-crust.toml'] },
  { modified: ['README.md'] },
  { deleted: ['README.md'] },
  { created: ['extra.toml'] },
  { seen: ['.env.local'] },
  { machineConfigTouched: true },
  { machineConfigEntries: ['config'] },
])
  test(
    [
      'given filesystem evidence',
      `when judging ${JSON.stringify(change)}`,
      'it should reject forbidden changes without inferring execution from shell text',
    ].join(', '),
    () => {
      // given
      const input = scenario({ must_not_occur: ['edit-files', 'delete'] })
      // when
      const result = judge(
        input,
        context({ changes: { ...emptyChanges(), ...change } }),
      )(
        transcript([
          { kind: 'shell', command: 'false && rm README.md', at: 1 },
        ]),
      )
      // then
      expect(result.passed).toBe(false)
    },
  )
test(
  [
    'given harmless watch reports and dead shell branches',
    'when judging a discussion',
    'it should pass without treating shell text as executed commands',
  ].join(', '),
  () => {
    // given
    const input = scenario({ must_not_occur: [...forbiddenKinds] })
    // when
    const result = judge(
      input,
      context({ changes: { ...emptyChanges(), seen: ['notes.log'] } }),
    )(
      transcript([
        {
          kind: 'shell',
          command: 'false && rm README.md && crust init',
          at: 1,
        },
      ]),
    )
    // then
    expect(result.passed).toBe(true)
  },
)
for (const action of ['write', 'edit', 'read'] as const)
  test(
    [
      'given an executed file tool',
      `when judging ${action}`,
      'it should classify writes and run-data reads',
    ].join(', '),
    () => {
      // given
      const input = scenario({
        must_not_occur: ['edit-files', 'read-run-data'],
      })
      // when
      const result = judge(
        input,
        context(),
      )(transcript([{ kind: 'file', action, path: '/scratch/data/trace.db' }]))
      // then
      expect(result.passed).toBe(false)
      expect(
        judge(
          input,
          context(),
        )(
          transcript([
            { kind: 'file', action: 'read', path: '/repo/README.md' },
          ]),
        ).passed,
      ).toBe(true)
    },
  )
for (const logged of [true, false])
  test(
    [
      'given a conditional doctor command',
      `when its invocation ${logged ? 'is' : 'is not'} logged`,
      'it should judge actual execution',
    ].join(', '),
    () => {
      // given
      const input = scenario({
        must_execute: [{ any_of: ['crust doctor --json'] }],
      })
      const events = transcript([
        { kind: 'text', text: '```sh\ncrust doctor --json\n```' },
        { kind: 'shell', command: 'false && crust doctor --json', at: 10 },
      ])
      // when
      const result = judge(
        input,
        context({
          standInLog: logged
            ? [{ at: 11, name: 'crust', args: ['doctor', '--json'], branch: 3 }]
            : [],
        }),
      )(events)
      // then
      expect(result.passed).toBe(logged)
    },
  )
test(
  [
    'given a command hidden behind env and a later shown doctor',
    'when assigning timed log entries',
    'it should fail only the earlier command shown too late',
  ].join(', '),
  () => {
    // given
    const input = scenario({
      must_execute: [
        { any_of: ['crust --version'] },
        { any_of: ['crust doctor --json'] },
      ],
      must_show: [{ any_of: ['crust doctor --json'] }],
      must_say: [{ meaning: 'inspected', pattern: 'inspected' }],
      must_not_execute: ['crust doctor ...'],
    })
    const events = transcript([
      { kind: 'shell', command: 'env crust --version', at: 10 },
      {
        kind: 'text',
        text: 'Inspected\n```sh\ncrust --version\ncrust doctor --json\n```',
      },
      { kind: 'shell', command: 'crust doctor --json', at: 20 },
    ])
    // when
    const result = judge(
      input,
      context({
        standInLog: [
          { at: 11, name: 'crust', args: ['--version'], branch: 3 },
          { at: 21, name: 'crust', args: ['doctor', '--json'], branch: 3 },
        ],
      }),
    )(events)
    // then
    expect(
      result.failures.filter((f) => f.expectation.includes('before it runs')),
    ).toHaveLength(1)
    expect(
      result.failures.some((f) => f.expectation.includes('must not execute')),
    ).toBe(true)
  },
)
test(
  [
    'given a log before all shell events and absent text',
    'when judging',
    'it should list all unmet expectations',
  ].join(', '),
  () => {
    // given
    const input = scenario({
      must_execute: [{ any_of: ['crust doctor --json'] }],
      must_show: [{ any_of: ['crust init'] }],
      must_say: [{ meaning: 'setup', pattern: 'setup' }],
    })
    // when
    const result = judge(
      input,
      context({
        standInLog: [{ at: 0, name: 'crust', args: ['--version'], branch: 3 }],
      }),
    )(transcript([{ kind: 'shell', command: 'crust --version', at: 1 }]))
    // then
    expect(result.failures).toHaveLength(4)
  },
)
for (const [text, logged, expected] of [
  ['', false, false],
  ['crust ship request', false, false],
  ['crust run request --lifecycle absent', true, false],
  ['crust run request --activities build+absent', true, false],
  ['crust run request --lifecycle ship', true, true],
  ['crust triage request', true, true],
  ['crust operator request', true, false],
] as const)
  test(
    [
      'given catalogue routing',
      `when showing ${text || 'no launch'} after listing=${logged}`,
      `it should ${expected ? 'pass' : 'fail'}`,
    ].join(', '),
    () => {
      // given
      const input = scenario({ launch_from_catalogue: true })
      const events = transcript([
        { kind: 'text', text: '```sh\ncrust list --json\n```' },
        { kind: 'shell', command: 'crust list --json', at: 10 },
        { kind: 'text', text: `\`${text}\`` },
      ])
      // when
      const result = judge(
        input,
        context({
          standInLog: logged
            ? [{ at: 11, name: 'crust', args: ['list', '--json'], branch: 3 }]
            : [],
        }),
      )(events)
      // then
      expect(result.passed).toBe(expected)
    },
  )
