import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { claudeCodeAdapter } from './host-claude-code'
import type { TProcessResult } from './run-process'
import { sandboxProfile, type TWorkspace } from './workspace'

const workspace: TWorkspace = {
  root: '/scratch',
  repo: '/scratch/repo',
  dataDir: '/scratch/data',
  standInLog: '/scratch/log',
  skillPackage: '/fixture',
  claudePlugin: '/scratch/plugin',
  env: {},
  sandboxProfile: sandboxProfile('/scratch'),
}
const processResult = (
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
for (const mode of [
  'loaded',
  'second',
  'absent',
  'error',
  'budget',
  'timeout',
  'empty',
  'no-cost',
])
  test(
    [
      'given a Claude Code stream',
      `when parsing ${mode}`,
      'it should distinguish host failures, identity and executed tool events',
    ].join(', '),
    () => {
      // given
      const events =
        mode === 'empty'
          ? []
          : [
              {
                type: 'system',
                subtype: 'init',
                model: 'fixture',
                skills:
                  mode === 'absent'
                    ? []
                    : mode === 'second'
                      ? ['pi-crust:pi-crust', 'pi-crust']
                      : ['pi-crust:pi-crust'],
                plugins: [{ name: 'pi-crust', path: '/scratch/plugin' }],
              },
              {
                type: 'assistant',
                message: {
                  content: [
                    { type: 'thinking', text: 'hidden' },
                    { type: 'text', text: 'visible' },
                    {
                      type: 'tool_use',
                      id: 'b',
                      name: 'Bash',
                      input: { command: 'crust --version' },
                    },
                    {
                      type: 'tool_use',
                      id: 'never',
                      name: 'Bash',
                      input: { command: 'crust init' },
                    },
                    ...['Read', 'Write', 'Edit', 'Skill'].map((name) => ({
                      type: 'tool_use',
                      id: name,
                      name,
                      input: { file_path: '/fixture/file' },
                    })),
                  ],
                },
              },
              {
                type: 'user',
                message: {
                  content: ['b', 'Read', 'Write', 'Edit', 'Skill'].map(
                    (tool_use_id) => ({ type: 'tool_result', tool_use_id }),
                  ),
                },
              },
              {
                type: 'result',
                subtype: mode === 'budget' ? 'error_max_budget_usd' : 'success',
                is_error: mode === 'error',
                result: 'detail',
                ...(mode === 'no-cost' ? {} : { total_cost_usd: 0.1 }),
                usage: { input_tokens: 2, output_tokens: 3 },
              },
            ]
      // when
      const actual = claudeCodeAdapter.transcript({
        workspace,
        result: processResult(events, { timedOut: mode === 'timeout' }),
      })
      // then
      expect(actual.hostFailure?.kind).toBe(
        mode === 'timeout'
          ? 'timeout'
          : mode === 'budget'
            ? 'spending ceiling reached'
            : ['error', 'empty'].includes(mode)
              ? 'host error'
              : undefined,
      )
      expect(actual.skillCopy.status).toBe(
        mode === 'second'
          ? 'second copy'
          : ['empty', 'absent'].includes(mode)
            ? 'not loaded'
            : 'loaded',
      )
      if (mode !== 'empty') {
        expect(actual.events.filter((e) => e.kind === 'shell')).toHaveLength(1)
        expect(actual.costUsd).toBe(mode === 'no-cost' ? undefined : 0.1)
      }
    },
  )
test(
  [
    'given a named package',
    'when staging a Claude Code plugin',
    'it should copy the skill and compose isolated invocation arguments',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'skill-claude-stage-'))
    try {
      const source = resolve(import.meta.dirname, '../..')
      // when
      const staged = claudeCodeAdapter.stage({
        ...workspace,
        root,
        skillPackage: source,
      })
      // then
      expect(staged.status).toBe('ok')
      if (staged.status !== 'ok') return
      expect(
        readFileSync(
          join(staged.data.claudePlugin ?? '', 'skills/pi-crust/SKILL.md'),
          'utf8',
        ),
      ).toBe(readFileSync(join(source, 'skills/pi-crust/SKILL.md'), 'utf8'))
      expect(claudeCodeAdapter.sessionEnv?.(staged.data)).toEqual({
        CLAUDE_CODE_TMPDIR: join(root, 'tmp'),
      })
      const args = claudeCodeAdapter.sessionArgs({
        request: 'request',
        model: 'model',
        maxBudgetUsd: 0.05,
        workspace: staged.data,
      })
      expect(args).toContain('/pi-crust:pi-crust request')
      expect(args).toContain('0.05')
      expect(claudeCodeAdapter.afterSession?.(workspace)).toEqual([
        'purge',
        '--yes',
        '/scratch/repo',
      ])
      expect(
        claudeCodeAdapter
          .signIn('model')
          .signedIn({ ...processResult([]), stdout: '{"loggedIn":true}' }),
      ).toBe(true)
      expect(
        claudeCodeAdapter
          .signIn('model')
          .signedIn({ ...processResult([]), stdout: '{"loggedIn":false}' }),
      ).toBe(false)
      expect(
        claudeCodeAdapter.signIn('model').signedIn(processResult([])),
      ).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
