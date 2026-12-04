import { expect, test } from 'bun:test'
import {
  earlierVersionReason,
  INVOCATION_FILENAME,
  invocationOf,
  RESUME_FLAG,
  RESUME_SHORT,
  RUN_ID_FLAG,
  RUN_ID_SHORT,
  resumeArgv,
} from './invocation'

for (const argv of [[], ['bun'], ['bun', '/runtime/cli.ts']])
  test(
    [
      `given incomplete process argv ${JSON.stringify(argv)}`,
      'when interpreted as an invocation',
      'it should return an empty command and arguments',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = invocationOf(argv)
      // then
      expect(actual).toEqual({ command: '', argv: [] })
    },
  )
test(
  [
    'given dispatcher process argv',
    'when interpreted as an invocation',
    'it should retain the command and prompt boundary',
  ].join(', '),
  () => {
    // given
    const argv = [
      'node',
      '/pkg/runtime/cli.js',
      'gh-issue',
      'add a /health endpoint',
      '--approve-after',
      'plan',
    ]
    // when
    const actual = invocationOf(argv)
    // then
    expect(actual).toEqual({
      command: 'gh-issue',
      argv: ['add a /health endpoint', '--approve-after', 'plan'],
    })
    expect(INVOCATION_FILENAME).toBe('invocation.json')
  },
)
for (const argv of [
  ['two word prompt'],
  ['two word prompt', RUN_ID_FLAG, 'old', RESUME_FLAG],
  ['two word prompt', RUN_ID_SHORT, 'old', RESUME_SHORT],
  ['two word prompt', `${RUN_ID_FLAG}=old`, RESUME_SHORT],
  ['two word prompt', `${RUN_ID_SHORT}=old`, RESUME_FLAG],
  ['two word prompt', RUN_ID_FLAG],
])
  test(
    [
      `given recorded arguments ${JSON.stringify(argv)}`,
      'when resuming',
      'it should replace resume options while preserving the prompt as one argument',
    ].join(', '),
    () => {
      // given — the definition or table above supplies the input
      // when
      const actual = resumeArgv(argv, 'new')
      // then
      expect(actual).toEqual(['two word prompt', '--run-id', 'new', '--resume'])
    },
  )
test(
  [
    'given a run recorded by an earlier version',
    'when explaining a refusal',
    'it should name the run and compatibility boundary',
  ].join(', '),
  () => {
    // given — the definition or table above supplies the input
    // when
    const actual = earlierVersionReason('abc')
    // then
    expect(actual).toBe(
      'cannot resume abc: it was recorded by an earlier version of pi-crust, and this version cannot resume it',
    )
  },
)
