import { expect, test } from 'bun:test'
import { shellCommands, shownCommands } from './shell-commands'

for (const [source, expected] of [
  [
    "cd /r && X=y crust ship 'two words' >out 2>&1 &",
    [
      ['cd', '/r'],
      ['crust', 'ship', 'two words'],
    ],
  ],
  [
    'false || (crust --version); crust doctor --json | tee log',
    [
      ['false'],
      ['crust', '--version'],
      ['crust', 'doctor', '--json'],
      ['tee', 'log'],
    ],
  ],
  [
    'crust run "$(cat <<\'REQUEST\'\nA (quoted) request\nREQUEST\n)" --lifecycle ship',
    [
      [
        'crust',
        'run',
        "$(cat <<'REQUEST'\nA (quoted) request\nREQUEST\n)",
        '--lifecycle',
        'ship',
      ],
    ],
  ],
  [
    'crust ship one\\ two\ncrust ship "a b"',
    [
      ['crust', 'ship', 'one two'],
      ['crust', 'ship', 'a b'],
    ],
  ],
  ['A=b B=c', []],
  ['crust ""', [['crust', '']]],
] as const)
  test(
    [
      'given shell text',
      `when parsing ${source}`,
      'it should retain argument boundaries',
    ].join(', '),
    () => {
      // given
      // when
      const result = shellCommands(source)
      // then
      expect(result.map((c) => c.words)).toEqual(expected)
    },
  )
test(
  [
    'given assistant text',
    'when extracting shown commands',
    'it should distinguish blocks from inline commands',
  ].join(', '),
  () => {
    // given
    const text =
      'Run `crust list` later.\n```bash\n$ crust --version\n```\n~~~text\ncrust doctor --json\n~~~'
    // when
    const result = shownCommands(text)
    // then
    expect(result.blocks.map((c) => c.words)).toEqual([
      ['crust', '--version'],
      ['crust', 'doctor', '--json'],
    ])
    expect(result.all).toHaveLength(3)
    expect(shellCommands('crust list > out')[0]?.redirects).toEqual(['out'])
  },
)
