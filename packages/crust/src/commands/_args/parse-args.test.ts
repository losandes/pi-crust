import { expect, test } from 'bun:test'
import { z } from 'zod'
import { defineArgs } from './arg-specs'
import { parseArgs } from './parse-args'

const args = defineArgs({
  runId: {
    kind: 'positional',
    usage: '<run-id>',
    description: 'the run',
    schema: z.string().min(1),
  },
  activity: {
    kind: 'positional',
    usage: '<activity>',
    description: 'the Activity',
    schema: z.string().optional(),
  },
  text: {
    kind: 'positional',
    variadic: true,
    usage: '<text>',
    description: 'the instruction',
    schema: z.string().optional(),
  },
  note: {
    kind: 'value',
    flag: '--note',
    short: '-n',
    usage: '--note <text>',
    description: 'a note',
    schema: z.string().optional(),
  },
  tag: {
    kind: 'value',
    flag: '--tag',
    usage: '--tag <value>',
    description: 'a tag',
    repeatable: true,
    schema: z.array(z.string()).optional(),
  },
  host: {
    kind: 'value',
    flag: '--host',
    valueOptional: true,
    usage: '--host [<address>]',
    description: 'bind address',
    schema: z.string().optional(),
  },
  detach: {
    kind: 'switch',
    flag: '--detach',
    short: '-d',
    usage: '--detach',
    description: 'detach',
    schema: z.boolean().default(false),
  },
  hidden: {
    kind: 'value',
    flag: '--hidden',
    short: '-h',
    usage: '--hidden <value>',
    description: 'not suggested',
    hidden: true,
    schema: z.string().optional(),
  },
})
const successes = [
  { argv: ['--', 'abc'], expected: { runId: 'abc', detach: false } },
  {
    argv: ['abc', 'build', '--', '--detach', '-text', '--'],
    expected: {
      runId: 'abc',
      activity: 'build',
      text: '--detach -text --',
      detach: false,
    },
  },
  { argv: ['abc'], expected: { runId: 'abc', detach: false } },
  {
    argv: ['abc', '--note', 'fix'],
    expected: { runId: 'abc', note: 'fix', detach: false },
  },
  {
    argv: ['--note', 'fix', 'abc'],
    expected: { runId: 'abc', note: 'fix', detach: false },
  },
  {
    argv: ['abc', '--note', '-9 is wrong'],
    expected: { runId: 'abc', note: '-9 is wrong', detach: false },
  },
  { argv: ['--detach', 'abc'], expected: { runId: 'abc', detach: true } },
  {
    argv: ['abc', 'build', '--detach', 'do', 'it', '--note', 'fix', 'now'],
    expected: {
      runId: 'abc',
      activity: 'build',
      text: 'do it now',
      note: 'fix',
      detach: true,
    },
  },
  {
    argv: ['abc', '--note=first=second'],
    expected: { runId: 'abc', note: 'first=second', detach: false },
  },
  {
    argv: ['abc', '-n=first', '--note', 'last'],
    expected: { runId: 'abc', note: 'last', detach: false },
  },
  {
    argv: ['abc', '--tag', 'one', '--tag=two'],
    expected: { runId: 'abc', tag: ['one', 'two'], detach: false },
  },
  {
    argv: ['abc', '--host'],
    expected: { runId: 'abc', host: '', detach: false },
  },
  {
    argv: ['abc', '--host', '--detach'],
    expected: { runId: 'abc', host: '', detach: true },
  },
  {
    argv: ['abc', '--host', '127.0.0.1'],
    expected: { runId: 'abc', host: '127.0.0.1', detach: false },
  },
  {
    argv: ['abc', '--hidden', 'yes'],
    expected: { runId: 'abc', hidden: 'yes', detach: false },
  },
  {
    argv: ['abc', '-h=secret', '-d'],
    expected: { runId: 'abc', hidden: 'secret', detach: true },
  },
  {
    argv: ['abc', 'build', 'two words'],
    expected: {
      runId: 'abc',
      activity: 'build',
      text: 'two words',
      detach: false,
    },
  },
]
for (const { argv, expected } of successes)
  test(
    [
      `given ${JSON.stringify(argv)}`,
      'when parsed',
      'it should preserve values and positional boundaries',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = parseArgs(args)(argv)
      // then
      expect(actual).toEqual({ status: 'ok', data: expected })
    },
  )
const failures = [
  { argv: [], message: 'missing <run-id>' },
  { argv: ['--note'], message: '--note needs a value' },
  { argv: ['abc', '--detach=true'], message: '--detach takes no value' },
  { argv: ['abc', '-d=false'], message: '--detach takes no value' },
  {
    argv: ['abc', '--notes'],
    message: 'unknown flag: --notes — did you mean --note?',
  },
  {
    argv: ['abc', '--detac'],
    message: 'unknown flag: --detac — did you mean --detach?',
  },
  { argv: ['abc', '-no'], message: 'unknown flag: -no — did you mean -n?' },
  { argv: ['abc', '--hid'], message: 'unknown flag: --hid' },
  { argv: ['abc', '--zz=value'], message: 'unknown flag: --zz' },
  { argv: ['-', 'abc'], message: 'unknown flag: - — did you mean --note?' },
  { argv: ['-x', 'abc'], message: 'unknown flag: -x' },
]
for (const { argv, message } of failures)
  test(
    [
      `given ${JSON.stringify(argv)}`,
      'when parsing fails',
      'it should report the first token failure or missing positional',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = parseArgs(args)(argv)
      // then
      expect(actual).toEqual({
        status: 'error',
        error: { kind: 'usage', messages: [message] },
      })
    },
  )
test(
  [
    'given one required positional and two constrained values',
    'when tokens fail schemas',
    'it should collect schema failures without duplicating the missing positional',
  ].join(', '),
  () => {
    // given
    const spec = defineArgs({
      one: {
        kind: 'positional',
        usage: '<one>',
        description: 'one',
        schema: z.string().min(1),
      },
      two: {
        kind: 'value',
        flag: '--two',
        usage: '--two <value>',
        description: 'two',
        schema: z.string().min(2, 'too short'),
      },
      three: {
        kind: 'value',
        flag: '--three',
        usage: '--three <value>',
        description: 'three',
        schema: z.string().min(2, 'also too short'),
      },
    })
    // when
    const actual = parseArgs(spec)(['--two', '', '--three', 'x'])
    // then
    expect(actual).toEqual({
      status: 'error',
      error: {
        kind: 'usage',
        messages: ['missing <one>', 'too short', 'also too short'],
      },
    })
  },
)
test(
  [
    'given no variadic positional',
    'when an extra positional follows a filled one',
    'it should refuse that argument by name',
  ].join(', '),
  () => {
    // given
    const spec = defineArgs({
      one: {
        kind: 'positional',
        usage: '<one>',
        description: 'one',
        schema: z.string(),
      },
    })
    // when
    const actual = parseArgs(spec)(['first', 'extra', '--unknown'])
    // then
    expect(actual).toEqual({
      status: 'error',
      error: { kind: 'usage', messages: ['unexpected argument "extra"'] },
    })
  },
)
test(
  [
    'given no argument definitions',
    'when parsed with no tokens',
    'it should return an empty typed object',
  ].join(', '),
  () => {
    // given — the definition or table above supplies the input
    // when
    const actual = parseArgs(defineArgs({}))([])
    // then
    expect(actual).toEqual({ status: 'ok', data: {} })
  },
)
