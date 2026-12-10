import { expect, test } from 'bun:test'
import { CRUST_COMMANDS } from './command-names.ts'
import { completeLine, type TSuggestion } from './complete-line.ts'
import type { TCatalogueRead } from './read-catalogue.ts'

const catalogue: TCatalogueRead = {
  status: 'ok',
  data: {
    lifecycles: [
      { name: 'bugfix', description: 'Fix.' },
      { name: 'de-risk', description: '' },
      { name: 'nightly-audit', description: 'Audit.' },
      { name: 'ship', description: 'Ship.' },
      { name: 'nightly-empty', description: '' },
    ],
    activities: [
      { name: 'plan', description: 'Plan.' },
      { name: 'build', description: 'Build.' },
      { name: 'code-review', description: '' },
    ],
  },
}
const commands = (prefix = '', head = ''): readonly TSuggestion[] =>
  CRUST_COMMANDS.filter(({ name }) => name.startsWith(prefix)).map(
    ({ name, summary }) => ({
      value: `${head + name} `,
      label: name,
      description: summary,
    }),
  )
const nightly = [
  {
    value: 'run --lifecycle nightly-audit ',
    label: 'nightly-audit',
    description: 'Lifecycle: Audit.',
  },
  {
    value: 'run --lifecycle nightly-empty ',
    label: 'nightly-empty',
    description: 'Lifecycle',
  },
]
const lifecycles = (head: string, prefix = '') =>
  catalogue.data.lifecycles
    .filter(({ name }) => name.startsWith(prefix))
    .map(({ name, description }) => ({
      label: name,
      value: `${head + name} `,
      ...(description ? { description } : {}),
    }))
const activities = (head: string, prefix = '') =>
  catalogue.data.activities
    .filter(({ name }) => name.startsWith(prefix))
    .map(({ name, description }) => ({
      label: name,
      value: head + name,
      ...(description ? { description } : {}),
    }))

for (const { line, expected } of [
  {
    line: '',
    expected: [
      ...commands(),
      ...catalogue.data.lifecycles
        .filter(({ name }) => !CRUST_COMMANDS.some((c) => c.name === name))
        .map(({ name, description }) => ({
          label: name,
          value: `run --lifecycle ${name} `,
          description: description ? `Lifecycle: ${description}` : 'Lifecycle',
        })),
    ],
  },
  { line: 're', expected: commands('re') },
  { line: '  re', expected: commands('re', '  ') },
  { line: 'shi', expected: commands('shi') },
  { line: 'ni', expected: nightly },
  { line: 'Re', expected: [] },
  { line: 'unknown', expected: [] },
  {
    line: 'run "fix the redirect" --lifecycle ',
    expected: lifecycles('run "fix the redirect" --lifecycle '),
  },
  {
    line: 'run "fix the redirect" -l ',
    expected: lifecycles('run "fix the redirect" -l '),
  },
  {
    line: 'run --lifecycle bu',
    expected: lifecycles('run --lifecycle ', 'bu'),
  },
  { line: 'run --activities ', expected: activities('run --activities ') },
  {
    line: 'run "add a health check" --activities plan,build,co',
    expected: activities(
      'run "add a health check" --activities plan,build,',
      'co',
    ),
  },
  {
    line: 'run "add a health check" --activities plan,bu',
    expected: activities('run "add a health check" --activities plan,', 'bu'),
  },
  { line: 'run -a plan+', expected: activities('run -a plan+') },
  { line: 'run -a plan+bu', expected: activities('run -a plan+', 'bu') },
  { line: 'run -a plan', expected: activities('run -a ', 'plan') },
  { line: 'run "fix the --lifecycle ', expected: [] },
  { line: "run don't --lifecycle ", expected: [] },
  { line: 'what can I run --lifecycle ', expected: [] },
  { line: 'ship --lifecycle ', expected: [] },
  { line: 'run --other ', expected: [] },
  { line: 'run ', expected: [] },
  {
    line: 'run "a \'literal\' quote" --lifecycle bu',
    expected: lifecycles('run "a \'literal\' quote" --lifecycle ', 'bu'),
  },
  {
    line: 'run \'a "literal" quote\' -l bu',
    expected: lifecycles('run \'a "literal" quote\' -l ', 'bu'),
  },
  {
    line: 'run fix\\ the\\ redirect --lifecycle bu',
    expected: lifecycles('run fix\\ the\\ redirect --lifecycle ', 'bu'),
  },
  {
    line: 'run "a \\"quote\\"" --lifecycle bu',
    expected: lifecycles('run "a \\"quote\\"" --lifecycle ', 'bu'),
  },
  {
    line: "run 'back\\slash' -l bu",
    expected: lifecycles("run 'back\\slash' -l ", 'bu'),
  },
  {
    line: 'run "😀 redirect" --lifecycle bu',
    expected: lifecycles('run "😀 redirect" --lifecycle ', 'bu'),
  },
  {
    line: 'run\t"fix"\t-l\tbu',
    expected: lifecycles('run\t"fix"\t-l\t', 'bu'),
  },
  { line: '\\re', expected: [] },
  { line: "'re", expected: [] },
]) {
  test(
    [
      `given typed line ${JSON.stringify(line)}`,
      'when completing against the catalogue',
      'it should offer exact full-line values',
    ].join(', '),
    () => {
      // given
      // when
      const result = completeLine(catalogue)(line)
      // then
      expect(result).toEqual(expected)
    },
  )
}
for (const error of ['crust-not-found', 'catalogue-unavailable'] as const) {
  for (const line of [
    '',
    're',
    'ni',
    'run --lifecycle ',
    'run --activities ',
  ]) {
    test(
      [
        `given ${error} and line ${JSON.stringify(line)}`,
        'when completing',
        'it should keep only available command names',
      ].join(', '),
      () => {
        // given
        const read: TCatalogueRead = { status: 'error', error }
        // when
        const result = completeLine(read)(line)
        // then
        expect(result).toEqual(
          error === 'catalogue-unavailable' && (line === '' || line === 're')
            ? commands(line)
            : [],
        )
      },
    )
  }
}
test(
  [
    'given a catalogue without nightly-audit',
    'when completing ni',
    'it should offer no invented Lifecycle',
  ].join(', '),
  () => {
    // given
    const read: TCatalogueRead = {
      status: 'ok',
      data: { lifecycles: [], activities: [] },
    }
    // when
    const actual = completeLine(read)('ni')
    // then
    expect(actual).toEqual([])
  },
)
