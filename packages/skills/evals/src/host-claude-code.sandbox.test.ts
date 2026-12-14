import { expect, test } from 'bun:test'
import { claudeCodeAdapter } from './host-claude-code'
import { sandboxProfile } from './workspace'

for (const asArray of [false, true])
  test(
    [
      'given a recorded Claude Code Bash startup failure',
      `when content is ${asArray ? 'an array' : 'text'}`,
      'it should report a host error instead of a skill expectation failure',
    ].join(', '),
    () => {
      // given
      const detail =
        "EPERM: operation not permitted, mkdir '/private/tmp/claude-501/[scratch-repository]'"
      const raw = [
        {
          type: 'system',
          subtype: 'init',
          skills: ['pi-crust:pi-crust'],
          plugins: [{ name: 'pi-crust', path: '/fixture/plugin' }],
        },
        {
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: 'fixture-call',
                name: 'Bash',
                input: { command: 'command -v crust' },
              },
            ],
          },
        },
        {
          type: 'user',
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'fixture-call',
                is_error: true,
                content: asArray ? [{ type: 'text', text: detail }] : detail,
              },
            ],
          },
        },
        { type: 'result', is_error: false, total_cost_usd: 0.01 },
      ]
      // when
      const actual = claudeCodeAdapter.transcript({
        workspace: {
          root: '/fixture',
          repo: '/fixture/repo',
          dataDir: '/fixture/data',
          skillPackage: '/fixture',
          claudePlugin: '/fixture/plugin',
          standInLog: '/fixture/log',
          env: {},
          sandboxProfile: sandboxProfile('/fixture'),
        },
        result: {
          exitCode: 0,
          stdout: '',
          stderr: '',
          timedOut: false,
          stdoutLines: raw.map((event, at) => ({
            at,
            line: JSON.stringify(event),
          })),
        },
      })
      // then
      expect(actual.hostFailure).toEqual({ kind: 'host error', detail })
      expect(actual.skillCopy.status).toBe('loaded')
      expect(actual.costUsd).toBe(0.01)
    },
  )
