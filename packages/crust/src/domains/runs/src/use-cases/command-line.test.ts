import { expect, test } from 'bun:test'
import { crustArgv, RUN_RECIPE, shellLine } from './command-line'

for (const [command, args, expected] of [
  ['run', ['a b', '--stream'], ['crust', 'run', 'a b', '--stream']],
  ['operator', [], ['crust', 'operator']],
  [
    'triage',
    ['name the top-level directories. change nothing.'],
    ['crust', 'triage', 'name the top-level directories. change nothing.'],
  ],
] as const)
  test(
    [
      `given a command ${command}`,
      'when composed',
      'it should retain the argv boundaries',
    ].join(', '),
    () => {
      // given — the table or definition supplies the input
      // when
      const actual = crustArgv(command, args)
      // then
      expect(actual).toEqual(expected)
      expect(RUN_RECIPE).toBe('run')
    },
  )
for (const [argv, expected] of [
  [['crust', 'run', 'simple', '--resume'], 'crust run simple --resume'],
  [
    ['crust', 'run', 'add a "health" endpoint'],
    `crust run ${JSON.stringify('add a "health" endpoint')}`,
  ],
  [['crust', 'triage', 'two words'], 'crust triage "two words"'],
  [[], ''],
] as const)
  test(
    [
      `given ${JSON.stringify(argv)}`,
      'when printed as a shell line',
      'it should quote only the arguments that need it',
    ].join(', '),
    () => {
      // given — the table or definition supplies the input
      // when
      const actual = shellLine(argv)
      // then
      expect(actual).toBe(expected)
    },
  )

for (const [argv, expected] of [
  [
    ['crust', 'run', 'add a /health endpoint'],
    'crust run "add a /health endpoint"',
  ],
  [
    ['crust', 'run', 'x', '--activities', 'review+code-review'],
    'crust run x --activities review+code-review',
  ],
] as const)
  test(
    [
      `given the existing shell-line example ${JSON.stringify(argv)}`,
      'when formatted',
      'it should preserve prompt quoting and concurrent activity spelling',
    ].join(', '),
    () => {
      // given
      const input = argv
      // when
      const actual = shellLine(input)
      // then
      expect(actual).toBe(expected)
    },
  )
