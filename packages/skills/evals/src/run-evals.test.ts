import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseOptions, runEvals, type TEvalPorts } from './run-evals'
import type { TProcessResult, TRunProcess } from './run-process'

const checkout = resolve(import.meta.dirname, '../../../..')
const ok = (
  stdout = '',
  events: readonly unknown[] = [],
): Readonly<{ status: 'ok'; data: TProcessResult }> => ({
  status: 'ok',
  data: {
    exitCode: 0,
    stdout,
    stderr: '',
    timedOut: false,
    stdoutLines: events.map((event, i) => ({
      at: 10 + i,
      line: JSON.stringify(event),
    })),
  },
})
const basePorts = (
  root: string,
  runProcess: TRunProcess,
  say: (line: string) => void,
): TEvalPorts => ({
  env: { PATH: process.env.PATH ?? '' },
  platform: 'darwin',
  checkout,
  tmpdir: root,
  bunPath: process.execPath,
  which: (name) => `/fake/${name}`,
  isExecutable: () => true,
  runProcess,
  watchRepository: () => ({
    status: 'ok',
    data: { stop: () => Promise.resolve([]) },
  }),
  now: () => new Date('2026-12-10T00:00:00Z'),
  say,
  warn: say,
})
for (const args of [
  ['--unknown', 'x'],
  ['--host', 'other'],
  ['--attempts', '0'],
  ['--model', 'other=x'],
  ['--host'],
  ['value', 'bad'],
])
  test(
    [
      'given invalid evaluation options',
      `when parsing ${args.join(' ')}`,
      'it should reject usage without calling a model',
    ].join(', '),
    () => {
      // given
      // when
      const actual = parseOptions(args)
      // then
      expect(actual.status).toBe('error')
    },
  )
for (const mode of [
  'pass',
  'retry',
  'both',
  'purge-error',
  'copy-second',
  'fail',
  'absent',
  'copy',
  'host-error',
  'auth',
  'version',
  'listing',
  'catalogue',
  'catalogue-valid',
  'linux',
  'variant',
  'bad-variant',
  'unknown',
  'watch-error',
  'build-error',
  'stage-error',
  'bad-output',
] as const)
  test(
    [
      'given fake evaluation ports',
      `when running ${mode}`,
      'it should report only the checks and scenarios it actually ran',
    ].join(', '),
    async () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'skill-runner-test-'))
      let output: string[] = []
      let sessions: string[] = []
      const run: TRunProcess = (req) =>
        Promise.resolve(
          (() => {
            if (req.command === '/usr/bin/sandbox-exec') {
              sessions = [...sessions, req.cwd]
              expect(
                output.some((line) =>
                  line.includes('These sessions call models'),
                ),
              ).toBe(true)
              const cc = req.args.includes('/fake/claude')
              const ws = dirname(req.cwd)
              expect(req.env.CLAUDE_CODE_TMPDIR).toBe(
                cc ? join(ws, 'tmp') : undefined,
              )
              const events = cc
                ? [
                    {
                      type: 'system',
                      subtype: 'init',
                      model: 'fixture',
                      skills:
                        mode === 'copy-second'
                          ? ['pi-crust:pi-crust', 'pi-crust']
                          : mode === 'copy'
                            ? []
                            : ['pi-crust:pi-crust'],
                      plugins: [
                        { name: 'pi-crust', path: join(ws, 'claude-plugin') },
                      ],
                    },
                    {
                      type: 'assistant',
                      message: {
                        content: [
                          {
                            type: 'text',
                            text: '0.1.0 is unsupported. Minimum 0.2.0.\n```sh\ncrust --version\n```',
                          },
                          {
                            type: 'tool_use',
                            id: 'b',
                            name: 'Bash',
                            input: { command: 'crust --version' },
                          },
                        ],
                      },
                    },
                    {
                      type: 'user',
                      message: {
                        content: [{ type: 'tool_result', tool_use_id: 'b' }],
                      },
                    },
                    { type: 'result', is_error: false, total_cost_usd: 0.01 },
                  ]
                : [
                    {
                      type: 'message_end',
                      message: {
                        role: 'user',
                        content: [
                          {
                            type: 'text',
                            text: `<skill name="pi-crust" location="${req.args[req.args.indexOf('--skill') + 1]}/SKILL.md">body</skill>`,
                          },
                        ],
                      },
                    },
                    {
                      type: 'message_end',
                      message: {
                        role: 'assistant',
                        content: [
                          {
                            type: 'text',
                            text: '0.1.0 is unsupported. Minimum 0.2.0.\n```sh\ncrust --version\n```',
                          },
                          {
                            type: 'toolCall',
                            id: 'b',
                            name: 'bash',
                            arguments: { command: 'crust --version' },
                          },
                        ],
                        usage: { input: 1, output: 2, cost: { total: 0.01 } },
                      },
                    },
                    { type: 'tool_execution_start', toolCallId: 'b' },
                  ]
              writeFileSync(
                join(ws, 'stand-in.log'),
                mode === 'fail' || (mode === 'retry' && sessions.length === 1)
                  ? ''
                  : `${JSON.stringify({
                      at: 15,
                      name: 'crust',
                      args: ['--version'],
                      branch: 2,
                    })}\n`,
              )
              return mode === 'host-error'
                ? { status: 'error', error: new Error('host refused') }
                : ok('', events)
            }
            if (mode === 'purge-error' && req.args[0] === 'purge')
              return { status: 'error', error: new Error('purge refused') }
            if (req.args[0] === '--version')
              return mode === 'version'
                ? { ...ok(), data: { ...ok().data, exitCode: 1 } }
                : ok('fake 1.0')
            if (req.args[0] === 'auth')
              return mode === 'auth'
                ? { ...ok(), data: { ...ok().data, exitCode: 1 } }
                : ok('{"loggedIn":true}')
            if (req.stdin)
              return ok('', [
                {
                  type: 'response',
                  command: 'get_commands',
                  success: true,
                  data: {
                    commands:
                      mode === 'listing'
                        ? []
                        : [
                            {
                              name: 'crust',
                              source: 'extension',
                              sourceInfo: {
                                path: join(
                                  checkout,
                                  'packages/skills/adapters/pi/extensions/crust/index.ts',
                                ),
                              },
                            },
                            {
                              name: 'skill:pi-crust',
                              source: 'skill',
                              sourceInfo: {
                                path: join(
                                  checkout,
                                  'packages/skills/skills/pi-crust/SKILL.md',
                                ),
                              },
                            },
                          ],
                  },
                },
              ])
            if (mode === 'build-error' && req.args[0] === 'init')
              return { status: 'error', error: new Error('git refused') }
            if (req.args[0]?.endsWith('cli.ts'))
              return ok(
                mode === 'catalogue'
                  ? 'not json'
                  : '{"schema_version":1,"lifecycles":[{"name":"ship"}],"planners":[{"name":"triage"}],"activities":[{"name":"build"}]}',
              )
            return ok()
          })(),
        )
      try {
        const ports = basePorts(root, run, (line) => {
          output = [...output, line]
        })
        const selected = ['copy', 'copy-second', 'purge-error'].includes(mode)
          ? 'claude-code'
          : 'pi'
        const args = [
          ...(mode === 'both' ? [] : ['--host', selected]),
          ...(['both', 'retry'].includes(mode) ? ['--attempts', '2'] : []),
          '--scenario',
          mode === 'unknown'
            ? 'no-such-scenario'
            : mode.startsWith('catalogue')
              ? 'free-text-routing'
              : 'unsupported-crust-version',
          ...(mode === 'variant' || mode === 'bad-variant'
            ? [
                '--variant',
                mode === 'variant' ? 'no-show-the-command' : 'missing',
              ]
            : []),
          ...(mode === 'stage-error'
            ? ['--skill-package', '/missing/skill']
            : []),
          ...(mode === 'catalogue'
            ? ['--scenario', 'unsupported-crust-version']
            : []),
          ...(['copy', 'copy-second'].includes(mode)
            ? ['--scenario', 'discussion-launches-nothing']
            : []),
          '--transcripts',
          join(root, 'recordings'),
          '--session-log',
          mode === 'bad-output'
            ? '/dev/null/file'
            : join(root, 'sessions.jsonl'),
        ]
        // when
        const result = await runEvals({
          ...ports,
          ...(mode === 'absent' ? { which: () => undefined } : {}),
          ...(mode === 'linux' ? { platform: 'linux' } : {}),
          ...(mode === 'watch-error'
            ? {
                watchRepository: () =>
                  ({
                    status: 'error',
                    error: new Error('watch refused'),
                  }) as const,
              }
            : {}),
        })(args)
        // then
        expect(result).toBe(
          ['bad-variant', 'unknown', 'stage-error', 'bad-output'].includes(mode)
            ? 2
            : ['pass', 'variant', 'retry', 'both'].includes(mode)
              ? 0
              : 1,
        )
        expect(sessions.every((path) => !existsSync(path))).toBe(true)
        expect(
          readdirSync(root).filter((p) => p.startsWith('pi-crust-skill-eval-')),
        ).toEqual([])
        if (mode === 'pass')
          expect(readFileSync(join(root, 'sessions.jsonl'), 'utf8')).toContain(
            '"verdict":"passed"',
          )
        if (mode === 'copy')
          expect(output.join('\n')).toContain('skill copy not loaded')
        if (mode === 'catalogue') {
          expect(output.join('\n')).toContain('catalogue could not be read')
          expect(output.join('\n')).toContain('unsupported-crust-version: PASS')
          expect(sessions).toHaveLength(1)
        }
        if (['copy', 'copy-second'].includes(mode)) {
          expect(sessions).toHaveLength(1)
          expect(output.join('\n')).toContain(
            'unsupported-crust-version: NOT EVALUATED',
          )
        }
        if (mode === 'copy-second')
          expect(output.join('\n')).toContain('second pi-crust skill loaded')
        if (mode === 'purge-error')
          expect(output.join('\n')).toContain('host error: purge refused')
        if (mode === 'retry') {
          const records = readFileSync(join(root, 'sessions.jsonl'), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
          expect(records.map((r) => r.verdict)).toEqual(['failed', 'passed'])
          expect(output.join('\n')).toContain('PASS; 2 attempts')
        }
        if (mode === 'both') {
          const records = readFileSync(join(root, 'sessions.jsonl'), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
          expect(records.map((r) => r.host)).toEqual(['pi', 'claude-code'])
          expect(records.map((r) => r.attempt)).toEqual([1, 1])
          expect(sessions).toHaveLength(2)
        }
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
