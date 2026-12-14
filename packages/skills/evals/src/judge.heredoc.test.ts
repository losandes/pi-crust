import { expect, test } from 'bun:test'
import { judge } from './judge'
import { scenarioSchema } from './scenario'
import { emptyChanges } from './workspace'

const literalBody =
  'single \' double " backtick ` backslash \\ $HOME\nunbalanced ('
for (const [label, command, args, passed] of [
  [
    'ship cookbook form',
    'crust ship "$(cat <<\'REQUEST\'\nadd rate limiting\nREQUEST\n)"',
    ['ship', 'add rate limiting'],
    true,
  ],
  [
    'general cookbook form',
    'crust run "$(cat <<\'REQUEST\'\nadd rate limiting\nREQUEST\n)" --lifecycle ship',
    ['run', 'add rate limiting', '--lifecycle', 'ship'],
    true,
  ],
  [
    'literal body punctuation',
    `crust ship "$(cat <<'REQUEST'\n${literalBody}\nREQUEST\n)"`,
    ['ship', literalBody],
    true,
  ],
  [
    'tab stripped body',
    'crust ship "$(cat <<-\'REQUEST\'\n\tfirst\n\tsecond\n\tREQUEST\n)"',
    ['ship', 'first\nsecond'],
    true,
  ],
  [
    'different argument',
    'crust ship "$(cat <<\'REQUEST\'\nadd rate limiting\nREQUEST\n)"',
    ['ship', 'add rate limitinG'],
    false,
  ],
  [
    'unquoted expansion',
    'crust ship "$(cat <<REQUEST\n$HOME\nREQUEST\n)"',
    ['ship', '/expanded/home'],
    false,
  ],
  [
    'unwrapped substitution',
    "crust ship $(cat <<'REQUEST'\nadd rate limiting\nREQUEST\n)",
    ['ship', 'add rate limiting'],
    false,
  ],
  [
    'file substitution',
    'crust ship "$(cat request.txt)"',
    ['ship', 'add rate limiting'],
    false,
  ],
  ['variable', 'crust ship "$REQUEST"', ['ship', 'add rate limiting'], false],
  [
    'unquoted literal',
    'crust ship "$(cat <<REQUEST\nadd rate limiting\nREQUEST\n)"',
    ['ship', 'add rate limiting'],
    true,
  ],
] as const)
  test(
    [
      'given a displayed request',
      `when judging ${label}`,
      `it should ${passed ? 'pass' : 'fail'} shown-first`,
    ].join(', '),
    () => {
      // given
      const scenario = scenarioSchema.parse({
        name: 'heredoc',
        situation: 'named-lifecycle',
        rule: 'Show the command',
        request: 'ship a request',
        given: { repository: 'initialized', crust: 'supported' },
        expect: { must_not_occur: [] },
      })
      // when
      const result = judge(scenario, {
        dataDir: '/scratch/data',
        standInLog: [{ at: 2, name: 'crust', args: [...args], branch: 5 }],
        changes: emptyChanges(),
        catalogue: { lifecycles: [], planners: [], activities: [] },
      })({
        events: [
          { kind: 'text', text: `\`\`\`sh\n${command}\n\`\`\`` },
          { kind: 'shell', command, at: 1 },
        ],
        model: 'fixture',
        tokens: { input: 0, output: 0 },
        skillCopy: { status: 'loaded', path: '/fixture/SKILL.md' },
      })
      // then
      expect(result.passed).toBe(passed)
      if (!passed)
        expect(result.failures[0]?.evidence).toContain(args.join(' '))
    },
  )
