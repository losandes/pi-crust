import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { resolvedPath, type THostAdapter } from './host-pi'
import type { TTranscript, TTranscriptEvent } from './judge'
import type { TProcessResult } from './run-process'
import type { TWorkspace } from './workspace'

const block = z
  .object({
    type: z.string(),
    id: z.string().optional(),
    tool_use_id: z.string().optional(),
    name: z.string().optional(),
    text: z.string().optional(),
    content: z
      .union([
        z.string(),
        z
          .array(z.object({ text: z.string().optional() }).passthrough())
          .transform((blocks) => blocks.map((b) => b.text ?? '').join('\n')),
      ])
      .optional(),
    input: z
      .object({
        command: z.string().optional(),
        file_path: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough()
const event = z
  .object({
    type: z.string(),
    subtype: z.string().optional(),
    model: z.string().optional(),
    skills: z.array(z.string()).optional(),
    plugins: z
      .array(z.object({ name: z.string(), path: z.string() }).passthrough())
      .optional(),
    message: z
      .object({ content: z.union([z.string(), z.array(block)]) })
      .passthrough()
      .optional(),
    total_cost_usd: z.number().optional(),
    usage: z
      .object({
        input_tokens: z.number().default(0),
        output_tokens: z.number().default(0),
        cache_read_input_tokens: z.number().default(0),
        cache_creation_input_tokens: z.number().default(0),
      })
      .passthrough()
      .optional(),
    is_error: z.boolean().optional(),
    result: z.string().optional(),
  })
  .passthrough()
export const parseClaudeCode = (
  input: Readonly<{ result: TProcessResult; workspace: TWorkspace }>,
): TTranscript => {
  const lines = input.result.stdoutLines.flatMap((line) => {
    const p = safeParseSettlement(() => event.parse(JSON.parse(line.line)))
    return p.status === 'ok' ? [{ at: line.at, event: p.data }] : []
  })
  const results = lines.filter((l) => l.event.type === 'result')
  const result = results.at(-1)?.event
  const assistants = lines.filter((l) => l.event.type === 'assistant')
  const completed = lines.flatMap((l) =>
    l.event.type === 'user' && Array.isArray(l.event.message?.content)
      ? l.event.message.content
          .filter((b) => b.type === 'tool_result')
          .map((b) => b.tool_use_id)
      : [],
  )
  const startupError = lines
    .flatMap((l) =>
      l.event.type === 'user' && Array.isArray(l.event.message?.content)
        ? l.event.message.content
        : [],
    )
    .find(
      (b) =>
        b.type === 'tool_result' &&
        /EPERM[^\n]*mkdir ['"]?\/private\/tmp\/claude-/.test(b.content ?? ''),
    )?.content
  const events = assistants.flatMap((l) => {
    const content = l.event.message?.content
    return Array.isArray(content)
      ? content.flatMap((b): TTranscriptEvent[] => {
          if (b.type === 'text') return [{ kind: 'text', text: b.text ?? '' }]
          if (b.type !== 'tool_use' || !completed.includes(b.id)) return []
          if (b.name === 'Bash')
            return [
              { kind: 'shell', command: b.input?.command ?? '', at: l.at },
            ]
          if (b.name && ['Read', 'Write', 'Edit'].includes(b.name))
            return [
              {
                kind: 'file',
                action:
                  b.name === 'Read'
                    ? 'read'
                    : b.name === 'Write'
                      ? 'write'
                      : 'edit',
                path: b.input?.file_path ?? '',
              },
            ]
          return []
        })
      : []
  })
  const init = lines.find(
    (l) => l.event.type === 'system' && l.event.subtype === 'init',
  )?.event
  const skills =
    init?.skills?.filter((s) => s === 'pi-crust' || s.endsWith(':pi-crust')) ??
    []
  const plugins = init?.plugins?.filter((p) => p.name === 'pi-crust') ?? []
  const second = skills.length > 1 || plugins.length > 1
  const loaded =
    skills.length === 1 &&
    skills[0] === 'pi-crust:pi-crust' &&
    plugins.length === 1 &&
    resolvedPath(plugins[0]?.path ?? '') ===
      resolvedPath(input.workspace.claudePlugin ?? '')
  const hostFailure = input.result.timedOut
    ? ({ kind: 'timeout', detail: 'session time limit exceeded' } as const)
    : result?.subtype === 'error_max_budget_usd'
      ? ({
          kind: 'spending ceiling reached',
          detail: result.result ?? result.subtype,
        } as const)
      : startupError ||
          result?.is_error ||
          !assistants.length ||
          !result ||
          input.result.exitCode !== 0
        ? ({
            kind: 'host error',
            detail:
              startupError ??
              result?.result ??
              (input.result.stderr || 'missing assistant or result'),
          } as const)
        : undefined
  return {
    events,
    model: init?.model ?? '',
    tokens: {
      input:
        (result?.usage?.input_tokens ?? 0) +
        (result?.usage?.cache_read_input_tokens ?? 0) +
        (result?.usage?.cache_creation_input_tokens ?? 0),
      output: result?.usage?.output_tokens ?? 0,
    },
    ...(result?.total_cost_usd === undefined
      ? {}
      : { costUsd: result.total_cost_usd }),
    ...(hostFailure ? { hostFailure } : {}),
    skillCopy: second
      ? { status: 'second copy', detail: 'multiple pi-crust skills or plugins' }
      : loaded
        ? {
            status: 'loaded',
            path: join(
              input.workspace.skillPackage,
              'skills/pi-crust/SKILL.md',
            ),
          }
        : {
            status: 'not loaded',
            detail: 'init did not list the named staged skill',
          },
  }
}
export const claudeCodeAdapter: THostAdapter = {
  name: 'claude-code',
  binary: 'claude',
  sessionEnv: (workspace) => ({
    CLAUDE_CODE_TMPDIR: join(workspace.root, 'tmp'),
  }),
  writablePaths: [],
  signIn: () => ({
    args: ['auth', 'status', '--json'],
    signedIn: (result) => {
      const p = safeParseSettlement(() =>
        z
          .object({ loggedIn: z.literal(true) })
          .passthrough()
          .parse(JSON.parse(result.stdout)),
      )
      return result.exitCode === 0 && p.status === 'ok'
    },
  }),
  stage: (workspace) =>
    safeParseSettlement(() => {
      const claudePlugin = join(workspace.root, 'claude-plugin')
      mkdirSync(join(claudePlugin, '.claude-plugin'), { recursive: true })
      mkdirSync(join(claudePlugin, 'skills'), { recursive: true })
      writeFileSync(
        join(claudePlugin, '.claude-plugin/plugin.json'),
        JSON.stringify({ name: 'pi-crust', version: '0.0.0' }),
      )
      cpSync(
        join(workspace.skillPackage, 'skills/pi-crust'),
        join(claudePlugin, 'skills/pi-crust'),
        { recursive: true },
      )
      return { ...workspace, claudePlugin }
    }),
  sessionArgs: (input) => [
    '-p',
    `/pi-crust:pi-crust ${input.request}`,
    '--model',
    input.model,
    '--output-format',
    'stream-json',
    '--verbose',
    '--no-session-persistence',
    '--plugin-dir',
    input.workspace.claudePlugin ?? '',
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--tools',
    'Bash,Read,Edit,Write,Glob,Grep,Skill',
    '--permission-mode',
    'bypassPermissions',
    '--max-budget-usd',
    String(input.maxBudgetUsd),
  ],
  transcript: parseClaudeCode,
  afterSession: (workspace) => ['purge', '--yes', workspace.repo],
}
