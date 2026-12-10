import { expect, test } from 'bun:test'
import { piAdapter } from './host-pi'
import type { TProcessResult } from './run-process'
import { sandboxProfile, type TWorkspace } from './workspace'

const workspace: TWorkspace = {
  root: '/scratch',
  repo: '/scratch/repo',
  dataDir: '/scratch/data',
  standInLog: '/scratch/log',
  skillPackage: '/fixture',
  env: {},
  sandboxProfile: sandboxProfile('/scratch'),
}
const result = (
  events: readonly unknown[],
  overrides: Partial<TProcessResult> = {},
): TProcessResult => ({
  exitCode: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  stdoutLines: events.map((e, at) => ({ at, line: JSON.stringify(e) })),
  ...overrides,
})
const assistant = (
  content: readonly unknown[],
  other: Readonly<Record<string, unknown>> = {},
) => ({
  type: 'message_end',
  message: { role: 'assistant', model: 'fixture', content, ...other },
})
for (const mode of [
  'loaded',
  'second',
  'absent',
  'error',
  'timeout',
  'zero-cost',
  'no-cost',
  'empty',
  'user-loaded',
])
  test(
    [
      'given a Pi stream',
      `when parsing ${mode}`,
      'it should verify skill identity, executed tools and cost',
    ].join(', '),
    () => {
      // given
      const events =
        mode === 'empty'
          ? []
          : [
              ...(mode === 'user-loaded'
                ? [
                    {
                      type: 'message_end',
                      message: {
                        role: 'user',
                        content: [
                          {
                            type: 'text',
                            text: '<skill name="pi-crust" location="/fixture/skills/pi-crust/SKILL.md">body</skill>',
                          },
                        ],
                      },
                    },
                  ]
                : []),
              assistant(
                [
                  { type: 'thinking', text: 'hidden' },
                  { type: 'text', text: 'visible' },
                  {
                    type: 'toolCall',
                    name: 'bash',
                    id: 'b',
                    arguments: { command: 'crust --version' },
                  },
                  {
                    type: 'toolCall',
                    name: 'bash',
                    id: 'never',
                    arguments: { command: 'crust init' },
                  },
                  ...(['absent', 'user-loaded'].includes(mode)
                    ? []
                    : [
                        {
                          type: 'toolCall',
                          name: 'read',
                          id: 'r',
                          arguments: {
                            path:
                              mode === 'second'
                                ? '/other/SKILL.md'
                                : '/fixture/skills/pi-crust/SKILL.md',
                          },
                        },
                      ]),
                  {
                    type: 'toolCall',
                    name: 'edit',
                    id: 'e',
                    arguments: { path: '/repo/file' },
                  },
                  {
                    type: 'toolCall',
                    name: 'write',
                    id: 'w',
                    arguments: { path: '/repo/file' },
                  },
                  { type: 'toolCall', name: 'unknown', id: 'u' },
                ],
                {
                  usage: {
                    input: 1,
                    output: 2,
                    ...(mode === 'no-cost'
                      ? {}
                      : { cost: { total: mode === 'zero-cost' ? 0 : 0.1 } }),
                  },
                  ...(mode === 'error'
                    ? { stopReason: 'error', errorMessage: 'refused' }
                    : {}),
                },
              ),
              ...['b', 'r', 'e', 'w', 'u'].map((toolCallId) => ({
                type: 'tool_execution_start',
                toolCallId,
              })),
            ]
      // when
      const actual = piAdapter.transcript({
        workspace,
        result: result(events, { timedOut: mode === 'timeout' }),
      })
      // then
      expect(actual.hostFailure?.kind).toBe(
        mode === 'timeout'
          ? 'timeout'
          : mode === 'error' || mode === 'empty'
            ? 'host error'
            : undefined,
      )
      expect(actual.skillCopy.status).toBe(
        mode === 'second'
          ? 'second copy'
          : mode === 'absent' || mode === 'empty'
            ? 'not loaded'
            : 'loaded',
      )
      if (mode !== 'empty') {
        expect(actual.events.filter((e) => e.kind === 'shell')).toHaveLength(1)
        expect(actual.costUsd).toBe(
          ['zero-cost', 'no-cost'].includes(mode) ? undefined : 0.1,
        )
      }
    },
  )
test(
  [
    'given Pi host configuration',
    'when composing checks and session arguments',
    'it should isolate the selected skill and extension',
  ].join(', '),
  () => {
    // given
    const listing = piAdapter.listing?.('/fixture')
    const commands = [
      {
        name: 'crust',
        source: 'extension',
        sourceInfo: { path: '/fixture/adapters/pi/extensions/crust/index.ts' },
      },
      {
        name: 'skill:pi-crust',
        source: 'skill',
        sourceInfo: { path: '/fixture/skills/pi-crust/SKILL.md' },
      },
    ]
    // when
    const args = piAdapter.sessionArgs({
      workspace,
      request: "I'd discuss",
      model: 'provider/model',
      maxBudgetUsd: 0.5,
    })
    // then
    expect(args.at(-1)).toBe("/crust I'd discuss")
    expect(args).toContain('--no-context-files')
    expect(args).toContain('/fixture/adapters/pi/extensions/crust/index.ts')
    expect(piAdapter.stage(workspace)).toEqual({
      status: 'ok',
      data: workspace,
    })
    expect(piAdapter.signIn('m').signedIn(result([]))).toBe(true)
    expect(piAdapter.signIn('m').signedIn(result([], { exitCode: 1 }))).toBe(
      false,
    )
    expect(
      listing?.check(
        result([
          {
            type: 'response',
            command: 'get_commands',
            success: true,
            data: { commands },
          },
        ]),
      ).status,
    ).toBe('ok')
    expect(
      listing?.check(
        result([
          {
            type: 'response',
            command: 'get_commands',
            success: true,
            data: { commands: [...commands, commands[0]] },
          },
        ]),
      ).status,
    ).toBe('error')
    expect(listing?.check(result([])).status).toBe('error')
    expect(
      listing?.check(
        result(
          [
            {
              type: 'response',
              command: 'get_commands',
              success: true,
              data: { commands },
            },
          ],
          { exitCode: 1 },
        ),
      ).status,
    ).toBe('error')
  },
)
