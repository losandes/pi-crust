import { expect, test } from 'bun:test'
import { shellCommands, shownCommands } from './shell-commands'

const body =
  'A single quote: \' and a double quote: "\nA backtick: `, a backslash: \\, $HOME and an unbalanced (\n$ keep this literal'
for (const [label, expression, expected] of [
  ['single-quoted delimiter', `"$(cat <<'REQUEST'\n${body}\nREQUEST\n)"`, body],
  [
    'double-quoted delimiter',
    '"$(cat <<"REQUEST"\nadd rate limiting\nREQUEST\n)"',
    'add rate limiting',
  ],
  [
    'escaped delimiter',
    '"$(cat <<\\REQUEST\nadd rate limiting\nREQUEST\n)"',
    'add rate limiting',
  ],
  [
    'tab stripping',
    '"$(cat <<-\'REQUEST\'\n\tfirst\n\t\tsecond\n\tREQUEST\n)"',
    'first\nsecond',
  ],
  [
    'unquoted literal',
    '"$(cat <<REQUEST\nadd rate limiting\nREQUEST\n)"',
    'add rate limiting',
  ],
  ['trailing newlines', '"$(cat <<\'REQUEST\'\ntext\n\n\nREQUEST\n)"', 'text'],
  ['empty body', '"$(cat <<\'REQUEST\'\nREQUEST\n)"', ''],
] as const)
  test(
    [
      'given a literal heredoc',
      `when parsing ${label}`,
      'it should expose the exact argument without executing it',
    ].join(', '),
    () => {
      // given
      const text = `crust run ${expression} --lifecycle ship`
      // when
      const actual = shellCommands(text)
      // then
      expect(actual.map((c) => c.words)).toEqual([
        ['crust', 'run', expected, '--lifecycle', 'ship'],
      ])
      expect(
        shownCommands(`\`\`\`sh\n${text}\n\`\`\``).blocks[0]?.words,
      ).toEqual(actual[0]?.words)
    },
  )
for (const expression of [
  '"$(cat <<REQUEST\n$HOME\nREQUEST\n)"',
  "$(cat <<'REQUEST\ntext\nREQUEST\n)",
  '"$(cat request.txt)"',
  '"$REQUEST"',
  'prefix"$(cat <<\'REQUEST\'\ntext\nREQUEST\n)"',
  '"$(cat <<REQUEST\n\\text\nREQUEST\n)"',
  '"$(cat <<REQUEST\n`pwd`\nREQUEST\n)"',
  "\"$(cat <<'REQUEST'\nmissing delimiter (",
  "\"$(cat <<'REQUEST'\ntext\nREQUEST\nmissing closing)",
  '"$(printf \'(literal)\' "x" \\x)"',
  '"$(echo (nested))"',
])
  test(
    [
      'given a nonliteral or incomplete expression',
      `when parsing ${JSON.stringify(expression)}`,
      'it should not substitute an expanded argument',
    ].join(', '),
    () => {
      // given
      const text = `crust ship ${expression}`
      // when
      const actual = shellCommands(text)
      // then
      expect(actual[0]?.words[2]).not.toBe('text')
      expect(actual[0]?.words[2]).not.toBe('/expanded/home')
    },
  )
