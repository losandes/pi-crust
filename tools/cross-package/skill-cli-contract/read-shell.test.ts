import { expect, test } from 'bun:test'
import { readShell } from './read-shell'

const cases = [
  {
    name: 'placeholders',
    text: 'crust resume <run-id> --decision end',
    commands: [
      { words: ['crust', 'resume', '<run-id>', '--decision', 'end'], line: 0 },
    ],
  },
  {
    name: 'background command',
    text: "crust run '<request>' --lifecycle <lifecycle-name> &",
    commands: [
      {
        words: ['crust', 'run', '<request>', '--lifecycle', '<lifecycle-name>'],
        line: 0,
      },
    ],
  },
  {
    name: 'quoted flag-like prose',
    text: "crust ship 'add a --verbose option to the importer'",
    commands: [
      {
        words: ['crust', 'ship', 'add a --verbose option to the importer'],
        line: 0,
      },
    ],
  },
  {
    name: 'quoted heredoc substitution',
    text: `crust run "$(cat <<'REQUEST'
<request>
REQUEST
)" --lifecycle <lifecycle-name>`,
    commands: [
      {
        words: [
          'crust',
          'run',
          "$(cat <<'REQUEST'\n<request>\nREQUEST\n)",
          '--lifecycle',
          '<lifecycle-name>',
        ],
        line: 0,
      },
      { words: ['cat'], line: 0 },
    ],
  },
  {
    name: 'literal heredoc body',
    text: `cat <<'EOF'
' "
crust bogus --x
EOF
crust list`,
    commands: [
      { words: ['cat'], line: 0 },
      { words: ['crust', 'list'], line: 4 },
    ],
  },
  {
    name: 'tab-stripped heredoc',
    text: 'cat <<-EOF\nx\n\tEOF\ncrust list',
    commands: [
      { words: ['cat'], line: 0 },
      { words: ['crust', 'list'], line: 3 },
    ],
  },
  {
    name: 'here-string',
    text: "cat <<< 'x'\ncrust list",
    commands: [
      { words: ['cat', '<<<', 'x'], line: 0 },
      { words: ['crust', 'list'], line: 1 },
    ],
  },
  {
    name: 'blank lines',
    text: '\n\ncrust list --json',
    commands: [{ words: ['crust', 'list', '--json'], line: 2 }],
  },
  {
    name: 'separators',
    text: 'X=1 crust list; crust config | cat && crust doctor',
    commands: [
      { words: ['X=1', 'crust', 'list'], line: 0 },
      { words: ['crust', 'config'], line: 0 },
      { words: ['cat'], line: 0 },
      { words: ['crust', 'doctor'], line: 0 },
    ],
  },
  {
    name: 'assignment substitution',
    text: "RUN=$(crust run 'x' --stream)",
    commands: [
      { words: ["RUN=$(crust run 'x' --stream)"], line: 0 },
      { words: ['crust', 'run', 'x', '--stream'], line: 0 },
    ],
  },
  {
    name: 'nested quotes',
    text: 'crust run "$(echo "a b")" --stream',
    commands: [
      { words: ['crust', 'run', '$(echo "a b")', '--stream'], line: 0 },
      { words: ['echo', 'a b'], line: 0 },
    ],
  },
  {
    name: 'escaped double quotes',
    text: 'crust run "say \\"hi\\" --now"',
    commands: [{ words: ['crust', 'run', 'say "hi" --now'], line: 0 }],
  },
  {
    name: 'line continuation',
    text: 'crust run a \\\n--stream',
    commands: [{ words: ['crust', 'run', 'a', '--stream'], line: 0 }],
  },
  {
    name: 'comments',
    text: '# crust bogus\ncrust list # --bogus',
    commands: [{ words: ['crust', 'list'], line: 1 }],
  },
  {
    name: 'adjacent pieces and empty words',
    text: `echo a'b'"c" '' "" a\\ b a#b \`x\` $HOME`,
    commands: [
      { words: ['echo', 'abc', '', '', 'a b', 'a#b', '`x`', '$HOME'], line: 0 },
    ],
  },
  {
    name: 'double-quote escaping',
    text: 'echo "a\\ b"',
    commands: [{ words: ['echo', 'a b'], line: 0 }],
  },
  {
    name: 'grouped substitution',
    text: 'echo $( (crust list); echo $(crust doctor))',
    commands: [
      { words: ['echo', '$( (crust list); echo $(crust doctor))'], line: 0 },
      { words: ['crust', 'list'], line: 0 },
      { words: ['echo', '$(crust doctor)'], line: 0 },
      { words: ['crust', 'doctor'], line: 0 },
    ],
  },
  {
    name: 'multiple heredocs and trailing words',
    text: 'cat <<A <<B tail\nx\nA\ny\nB\ncrust list',
    commands: [
      { words: ['cat', 'tail'], line: 0 },
      { words: ['crust', 'list'], line: 5 },
    ],
  },
  {
    name: 'closing heredoc at eof',
    text: 'cat <<EOF\nx\nEOF',
    commands: [{ words: ['cat'], line: 0 }],
  },
  {
    name: 'escaped newline within word',
    text: 'echo ab\\\ncd',
    commands: [{ words: ['echo', 'abcd'], line: 0 }],
  },
  {
    name: 'comment at eof',
    text: 'crust list # comment',
    commands: [{ words: ['crust', 'list'], line: 0 }],
  },
  { name: 'empty text', text: '', commands: [] },
] as const
for (const { name, text, commands } of cases) {
  test(
    [
      `given ${name}`,
      'when reading shell text',
      'it should preserve words and command locations',
    ].join(', '),
    () => {
      // given
      const input = text
      // when
      const actual = readShell(input)
      // then
      expect(actual).toEqual({ status: 'ok', data: commands })
    },
  )
}

const faults = [
  { text: "crust ship 'unfinished", line: 0, reason: 'unclosed single quote' },
  { text: 'echo a\ncrust ship "x', line: 1, reason: 'unclosed double quote' },
  { text: 'crust run "$(cat', line: 0, reason: 'unclosed $( substitution' },
  { text: 'cat <<EOF\nbody', line: 0, reason: 'unclosed heredoc EOF' },
  { text: 'echo a\ncat <<EOF', line: 1, reason: 'unclosed heredoc EOF' },
] as const
for (const { text, line, reason } of faults) {
  test(
    [
      `given ${reason} in ${JSON.stringify(text)}`,
      'when reading shell text',
      'it should return the opening line and fault',
    ].join(', '),
    () => {
      // given
      const input = text
      // when
      const actual = readShell(input)
      // then
      expect(actual).toEqual({ status: 'error', error: { line, reason } })
    },
  )
}
