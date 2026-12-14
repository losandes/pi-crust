import { expect, test } from 'bun:test'
import { runProcess } from './run-process'

const integration =
  process.env.RUN_INTEGRATION_TESTS === 'true' ? test : test.skip
for (const [name, args, expected] of [
  [
    'success',
    [
      '-e',
      'process.stdout.write("first\\nlast");process.stderr.write("diagnostic")',
    ],
    0,
  ],
  ['stdin', ['-e', 'process.stdin.on("data", b=>process.stdout.write(b))'], 0],
  ['nonzero', ['-e', 'process.exit(7)'], 7],
  ['timeout', ['-e', 'setTimeout(()=>{},10000)'], 124],
] as const)
  integration(
    [
      'given a child process',
      `when it exercises ${name}`,
      `it should return exit ${expected}`,
    ].join(', '),
    async () => {
      // given
      const request = {
        command: process.execPath,
        args,
        env: {},
        cwd: process.cwd(),
        timeoutSeconds: name === 'timeout' ? 0.05 : 5,
        ...(name === 'stdin' ? { stdin: 'input\n' } : {}),
      }
      // when
      const result = await runProcess(request)
      // then
      expect(result.status).toBe('ok')
      if (result.status !== 'ok') return
      expect(result.data.exitCode).toBe(expected)
      expect(result.data.timedOut).toBe(name === 'timeout')
      if (name === 'success') {
        expect(result.data.stdoutLines.map((l) => l.line)).toEqual([
          'first',
          'last',
        ])
        expect(result.data.stderr).toBe('diagnostic')
      }
      if (name === 'stdin') expect(result.data.stdout).toBe('input\n')
    },
  )
integration(
  [
    'given an absent executable',
    'when starting it',
    'it should return an error settlement',
  ].join(', '),
  async () => {
    // given
    // when
    const result = await runProcess({
      command: '/missing/skill-eval-executable',
      args: [],
      cwd: process.cwd(),
      env: {},
      timeoutSeconds: 1,
    })
    // then
    expect(result.status).toBe('error')
  },
)
