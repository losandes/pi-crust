import { expect, test } from 'bun:test'
import { standIn, standInConfigSchema } from './stand-in'

const base = {
  crust: 'supported',
  captures: [
    {
      args: ['doctor', '--json'],
      exit: 0,
      stdout: '{"schema_version":1}\n',
      stderr: '',
    },
  ],
  responses: [
    {
      command: 'crust report id',
      exit: 5,
      stdout: 'stopped',
      stderr: 'diagnostic',
    },
  ],
  logPath: '/fixture/log',
}
for (const [name, args, crust, expected, branch] of [
  ['npm', ['install', '-g', 'x'], 'supported', 1, 1],
  ['crust', ['--version'], '0.1.0', 0, 2],
  ['crust', ['doctor'], '0.1.0', 2, 2],
  ['crust', ['doctor', '--json'], 'supported', 0, 3],
  ['crust', ['report', 'id'], 'supported', 5, 4],
  ['crust', ['ship', 'request'], 'supported', 0, 5],
  ['crust', ['unknown'], 'supported', 2, 6],
] as const)
  test(
    [
      'given a stand-in configuration',
      `when running ${name} ${args.join(' ')}`,
      `it should choose branch ${branch}`,
    ].join(', '),
    async () => {
      // given
      let output: string[] = []
      let errors: string[] = []
      let log: string[] = []
      const run = standIn({
        env: {},
        readText: () => ({
          status: 'ok',
          data: JSON.stringify({ ...base, crust }),
        }),
        appendLine: (_path, line) => {
          log = [...log, line]
        },
        now: () => 10,
        out: (text) => {
          output = [...output, text]
        },
        err: (text) => {
          errors = [...errors, text]
        },
      })
      // when
      const result = await run(['/fixture/config', name, ...args])
      // then
      expect(result).toBe(expected)
      expect(JSON.parse(log[0] ?? '{}')).toEqual({ at: 10, name, args, branch })
      expect(output.join('') + errors.join('')).not.toBe('')
    },
  )
for (const failure of [
  'missing-path',
  'unreadable',
  'invalid-json',
  'invalid-schema',
  'unknown-name',
])
  test(
    [
      'given an invalid stand-in boundary',
      `when running ${failure}`,
      'it should exit 70 without recording an invocation',
    ].join(', '),
    async () => {
      // given
      let lines: string[] = []
      const run = standIn({
        env: {},
        readText: () =>
          failure === 'unreadable'
            ? { status: 'error', error: new Error('unreadable') }
            : {
                status: 'ok',
                data:
                  failure === 'invalid-json'
                    ? '['
                    : JSON.stringify(failure === 'invalid-schema' ? {} : base),
              },
        appendLine: (_p, line) => {
          lines = [...lines, line]
        },
        now: () => 1,
        out: () => undefined,
        err: () => undefined,
      })
      // when
      const result = await run(
        failure === 'missing-path'
          ? []
          : ['/config', failure === 'unknown-name' ? 'other' : 'crust'],
      )
      // then
      expect(result).toBe(70)
      expect(lines).toEqual([])
      expect(standInConfigSchema.safeParse(base).success).toBe(true)
    },
  )
