import { expect, test } from 'bun:test'
import { defineArgs } from './arg-specs'
import { parseArgs } from './parse-args'
import { REMOVED_FLAG_MESSAGE, runArgSpec } from './run-args'

const parse = parseArgs(defineArgs(runArgSpec))
const cases = [
  {
    argv: ['add a /health endpoint'],
    expected: {
      prompt: 'add a /health endpoint',
      resume: false,
      stream: false,
    },
  },
  {
    argv: [
      '--config',
      'other.toml',
      'implement the plan',
      '--run-id',
      'a1b2c3d4',
      '--commit=false',
    ],
    expected: {
      prompt: 'implement the plan',
      config: 'other.toml',
      runId: 'a1b2c3d4',
      commit: 'false',
      resume: false,
      stream: false,
    },
  },
  {
    argv: ['--base', 'HEAD~1', 'write up the change'],
    expected: {
      prompt: 'write up the change',
      base: 'HEAD~1',
      resume: false,
      stream: false,
    },
  },
  {
    argv: ['--resume', 'do the thing', '--run-id', 'a1b2c3d4'],
    expected: {
      prompt: 'do the thing',
      runId: 'a1b2c3d4',
      resume: true,
      stream: false,
    },
  },
  {
    argv: ['compose it', '--activities', 'plan,build,review+code-review'],
    expected: {
      prompt: 'compose it',
      activities: 'plan,build,review+code-review',
      resume: false,
      stream: false,
    },
  },
  {
    argv: ['rename the --steps flag in the docs'],
    expected: {
      prompt: 'rename the --steps flag in the docs',
      resume: false,
      stream: false,
    },
  },
  {
    argv: [
      'do the thing',
      '--handoff',
      'specs/{session_id}',
      '--name',
      'payments rewrite',
    ],
    expected: {
      prompt: 'do the thing',
      handoff: 'specs/{session_id}',
      name: 'payments rewrite',
      resume: false,
      stream: false,
    },
  },
  {
    argv: [
      'do the thing',
      '--handoff=specs/{run_id}',
      '--name=payments rewrite',
    ],
    expected: {
      prompt: 'do the thing',
      handoff: 'specs/{run_id}',
      name: 'payments rewrite',
      resume: false,
      stream: false,
    },
  },
  {
    argv: ['build it', '--lifecycle', 'sdlc', '-l=deliver'],
    expected: {
      prompt: 'build it',
      lifecycle: 'deliver',
      resume: false,
      stream: false,
    },
  },
  {
    argv: [
      'x',
      '--scope',
      'HEAD~2',
      '--approve-after',
      'plan',
      '--trust-level',
      'high',
      '--stream',
    ],
    expected: {
      prompt: 'x',
      scope: 'HEAD~2',
      approveAfter: 'plan',
      trustLevel: 'high',
      resume: false,
      stream: true,
    },
  },
]
for (const { argv, expected } of cases)
  test(
    [
      `given run arguments ${JSON.stringify(argv)}`,
      'when parsed with the shared spec',
      'it should retain every supplied option',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = parse(argv)
      // then
      expect(actual).toEqual({
        status: 'ok',
        data: { models: undefined, ...expected },
      })
    },
  )
const equivalents = [
  { short: ['-a', 'plan,build'], long: ['--activities', 'plan,build'] },
  { short: ['-c', 'false'], long: ['--commit', 'false'] },
  { short: ['-l', 'sdlc'], long: ['--lifecycle', 'sdlc'] },
  {
    short: ['-m', 'build=openai/gpt-5@high'],
    long: ['--model', 'build=openai/gpt-5@high'],
  },
  { short: ['-n', 'payments rewrite'], long: ['--name', 'payments rewrite'] },
  { short: ['-r'], long: ['--resume'] },
  { short: ['-id', 'a1b2c3d4'], long: ['--run-id', 'a1b2c3d4'] },
  { short: ['-l=sdlc'], long: ['--lifecycle=sdlc'] },
]
for (const { short, long } of equivalents)
  test(
    [
      `given ${short[0]} and its long form`,
      'when parsed',
      'it should produce the same typed arguments',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = parse(['do the thing', ...short])
      // then
      expect(actual.status).toBe('ok')
      expect(actual).toEqual(parse(['do the thing', ...long]))
    },
  )
const invalid = [
  {
    argv: ['--run-id', 'a1b2c3d4'],
    message: 'missing "<prompt or path/to/prompt.md>"',
  },
  { argv: [''], message: 'a prompt is required' },
  {
    argv: ['compose it', '--steps', 'plan,build'],
    message: REMOVED_FLAG_MESSAGE,
  },
  { argv: ['compose it', '--steps'], message: REMOVED_FLAG_MESSAGE },
  { argv: ['compose it', '--steps=plan,build'], message: REMOVED_FLAG_MESSAGE },
  {
    argv: ['do the thing', '--commit', 'true'],
    message: "--commit takes only 'false'",
  },
  {
    argv: ['do the thing', '--lifecycles', 'sdlc'],
    message: 'did you mean --lifecycle?',
  },
  { argv: ['do the thing', '--wat', 'x'], message: 'unknown flag: --wat' },
  {
    argv: ['do the thing', '--handof', 'specs'],
    message: 'did you mean --handoff',
  },
  {
    argv: ['do the thing', '--name', 'two\nlines'],
    message: '--name may not contain a newline',
  },
  {
    argv: ['do the thing', '--name', 'x'.repeat(201)],
    message: '--name is 201 characters; the limit is 200',
  },
  {
    argv: ['do the thing', '--handoff', ''],
    message: '--handoff takes a path',
  },
  { argv: ['-x', 'foo', 'the prompt'], message: 'unknown flag: -x' },
  { argv: ['-', 'the prompt'], message: 'unknown flag' },
  { argv: ['x', '--name'], message: '--name needs a value' },
  { argv: ['x', '--frob'], message: 'unknown flag: --frob' },
  { argv: ['x', '--resume=true'], message: '--resume takes no value' },
]
for (const { argv, message } of invalid)
  test(
    [
      `given invalid run arguments ${JSON.stringify(argv)}`,
      'when parsed',
      'it should refuse with the existing rule message',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = parse(argv)
      // then
      expect(actual.status).toBe('error')
      if (actual.status === 'error')
        expect(actual.error.messages.join('\n')).toContain(message)
    },
  )
const value = 'build=openai/gpt-5@high,test=@high'
const forms = [
  ['--model', value],
  [`--model=${value}`],
  ['-m', value],
  [`-m=${value}`],
]
for (const argv of forms) {
  test(
    [
      `given model form ${JSON.stringify(argv)}`,
      'when parsed',
      'it should preserve the raw override list',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = parse(['build it', ...argv])
      // then
      expect(actual.status === 'ok' && actual.data.models).toBe(value)
    },
  )
  for (const later of forms)
    test(
      [
        `given model forms ${JSON.stringify([argv, later])}`,
        'when both are supplied',
        'it should refuse to discard the earlier override',
      ].join(', '),
      () => {
        // given — the definition or table above supplies the input
        // when
        const actual = parse(['build it', ...argv, ...later])
        // then
        expect(actual.status === 'error' && actual.error.messages).toEqual([
          '--model was given more than once — combine the entries into one comma-separated list, e.g. --model build=openai/gpt-5,test=@high',
        ])
      },
    )
}
test(
  [
    'given an empty first model list',
    'when a second is supplied',
    'it should still reject the duplicate',
  ].join(', '),
  () => {
    // given — the definition or table above supplies the input
    // when
    const actual = parse(['build it', '--model=', '-m', value])
    // then
    expect(
      actual.status === 'error' && actual.error.messages.join(''),
    ).toContain('--model was given more than once')
  },
)
test(
  [
    'given the shared run spec',
    'when short names are collected',
    'it should define a unique spelling for each alias',
  ].join(', '),
  () => {
    // given
    const names = Object.values(runArgSpec).flatMap((arg) =>
      'short' in arg ? [arg.short] : [],
    )
    // when
    const unique = new Set(names)
    // then
    expect(unique.size).toBe(names.length)
  },
)
