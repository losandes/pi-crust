import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { TTranscript, TTranscriptEvent } from './judge'
import type { TProcessResult } from './run-process'
import type { THostName, TWorkspace } from './workspace'

export type THostAdapter = Readonly<{
  name: THostName
  binary: 'pi' | 'claude'
  writablePaths: readonly string[]
  signIn: (model: string) => Readonly<{
    args: readonly string[]
    signedIn: (result: TProcessResult) => boolean
  }>
  listing?: (skillPackage: string) => Readonly<{
    args: readonly string[]
    stdin: string
    check: (result: TProcessResult) => TSettlement<string>
  }>
  stage: (workspace: TWorkspace) => TSettlement<TWorkspace>
  sessionEnv?: (workspace: TWorkspace) => Readonly<Record<string, string>>
  sessionArgs: (
    input: Readonly<{
      request: string
      model: string
      maxBudgetUsd: number
      workspace: TWorkspace
    }>,
  ) => readonly string[]
  transcript: (
    input: Readonly<{ result: TProcessResult; workspace: TWorkspace }>,
  ) => TTranscript
  afterSession?: (workspace: TWorkspace) => readonly string[]
}>
const blockSchema = z
  .object({
    type: z.string(),
    text: z.string().optional(),
    name: z.string().optional(),
    id: z.string().optional(),
    arguments: z
      .object({ command: z.string().optional(), path: z.string().optional() })
      .passthrough()
      .optional(),
  })
  .passthrough()
const messageSchema = z
  .object({
    role: z.string(),
    content: z.union([z.string(), z.array(blockSchema)]),
    model: z.string().optional(),
    stopReason: z.string().optional(),
    errorMessage: z.string().optional(),
    usage: z
      .object({
        input: z.number().default(0),
        output: z.number().default(0),
        cacheRead: z.number().default(0),
        cacheWrite: z.number().default(0),
        cost: z.object({ total: z.number() }).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough()
const eventSchema = z
  .object({
    type: z.string(),
    message: messageSchema.optional(),
    toolCallId: z.string().optional(),
  })
  .passthrough()
export const resolvedPath = (path: string): string => {
  const result = safeParseSettlement(() => realpathSync(path))
  return result.status === 'ok' ? result.data : path
}
const resources = (pkg: string) => [
  '--no-session',
  '--offline',
  '--no-approve',
  '--no-mcp',
  '--no-context-files',
  '--no-themes',
  '--no-prompt-templates',
  '--no-extensions',
  '--extension',
  join(pkg, 'adapters/pi/extensions/crust/index.ts'),
  '--no-skills',
  '--skill',
  join(pkg, 'skills/pi-crust'),
]
export const parsePi = (
  input: Readonly<{ result: TProcessResult; workspace: TWorkspace }>,
): TTranscript => {
  const lines = input.result.stdoutLines.flatMap((line) => {
    const parsed = safeParseSettlement(() =>
      eventSchema.parse(JSON.parse(line.line)),
    )
    return parsed.status === 'ok' ? [{ at: line.at, event: parsed.data }] : []
  })
  const messages = lines.filter(
    (l) =>
      l.event.type === 'message_end' && l.event.message?.role === 'assistant',
  )
  const executed = lines.filter((l) => l.event.type === 'tool_execution_start')
  const events: TTranscriptEvent[] = messages.flatMap(({ event }) => {
    const blocks = event.message?.content
    if (!Array.isArray(blocks)) return []
    return blocks.flatMap((b): TTranscriptEvent[] => {
      if (b.type === 'text') return [{ kind: 'text', text: b.text ?? '' }]
      const call = executed.find((e) => e.event.toolCallId === b.id)
      if (!call || b.type !== 'toolCall') return []
      if (b.name === 'bash')
        return [
          { kind: 'shell', command: b.arguments?.command ?? '', at: call.at },
        ]
      if (b.name && ['read', 'write', 'edit'].includes(b.name))
        return [
          {
            kind: 'file',
            action:
              b.name === 'read'
                ? 'read'
                : b.name === 'write'
                  ? 'write'
                  : 'edit',
            path: b.arguments?.path ?? '',
          },
        ]
      return []
    })
  })
  const expected = resolvedPath(
    join(input.workspace.skillPackage, 'skills/pi-crust/SKILL.md'),
  )
  const reads = events.filter(
    (e) =>
      e.kind === 'file' &&
      e.action === 'read' &&
      basename(e.path) === 'SKILL.md',
  )
  const second = reads.some(
    (e) => e.kind === 'file' && resolvedPath(e.path) !== expected,
  )
  const userLoaded = lines.some(
    (l) =>
      l.event.message?.role === 'user' &&
      JSON.stringify(l.event.message.content).includes(
        `location=\\"${expected}\\"`,
      ),
  )
  const loaded =
    userLoaded ||
    reads.some((e) => e.kind === 'file' && resolvedPath(e.path) === expected)
  const tokens = messages.reduce(
    (sum, l) => ({
      input:
        sum.input +
        (l.event.message?.usage?.input ?? 0) +
        (l.event.message?.usage?.cacheRead ?? 0) +
        (l.event.message?.usage?.cacheWrite ?? 0),
      output: sum.output + (l.event.message?.usage?.output ?? 0),
    }),
    { input: 0, output: 0 },
  )
  const costs = messages.flatMap((l) =>
    l.event.message?.usage?.cost ? [l.event.message.usage.cost.total] : [],
  )
  const total = costs.reduce((a, b) => a + b, 0)
  const failed = messages.find((l) =>
    ['error', 'aborted'].includes(l.event.message?.stopReason ?? ''),
  )
  const hostFailure = input.result.timedOut
    ? ({ kind: 'timeout', detail: 'session time limit exceeded' } as const)
    : failed || !messages.length || input.result.exitCode !== 0
      ? ({
          kind: 'host error',
          detail:
            failed?.event.message?.errorMessage ??
            (input.result.stderr || 'no assistant message'),
        } as const)
      : undefined
  return {
    events,
    model: messages.at(-1)?.event.message?.model ?? '',
    tokens,
    ...(costs.length && (total > 0 || tokens.input + tokens.output === 0)
      ? { costUsd: total }
      : {}),
    ...(hostFailure ? { hostFailure } : {}),
    skillCopy: second
      ? { status: 'second copy', detail: 'read another SKILL.md' }
      : loaded
        ? { status: 'loaded', path: expected }
        : {
            status: 'not loaded',
            detail: 'named skill absent from user message and reads',
          },
  }
}
export const piAdapter: THostAdapter = {
  name: 'pi',
  binary: 'pi',
  writablePaths: [
    join(homedir(), '.pi/agent/settings.json.lock'),
    join(homedir(), '.pi/agent/auth.json.lock'),
  ],
  signIn: (model) => ({
    args: ['auth', 'check', '--model', model, '--json', '--no-refresh'],
    signedIn: (result) => result.exitCode === 0,
  }),
  listing: (pkg) => ({
    args: ['--mode', 'rpc', ...resources(pkg)],
    stdin: '{"id":"1","type":"get_commands"}\n',
    check: (result) =>
      safeParseSettlement(() => {
        const schema = z
          .object({
            type: z.literal('response'),
            command: z.literal('get_commands'),
            success: z.literal(true),
            data: z.object({
              commands: z.array(
                z
                  .object({
                    name: z.string(),
                    source: z.string(),
                    sourceInfo: z.object({ path: z.string() }).passthrough(),
                  })
                  .passthrough(),
              ),
            }),
          })
          .passthrough()
        const responses = result.stdoutLines.flatMap((line) => {
          const p = safeParseSettlement(() =>
            schema.parse(JSON.parse(line.line)),
          )
          return p.status === 'ok' ? [p.data] : []
        })
        const commands = responses.flatMap((r) => r.data.commands)
        for (const [name, source, path] of [
          ['skill:pi-crust', 'skill', join(pkg, 'skills/pi-crust/SKILL.md')],
          [
            'crust',
            'extension',
            join(pkg, 'adapters/pi/extensions/crust/index.ts'),
          ],
        ]) {
          const found = commands.filter((c) => c.name === name)
          if (
            found.length !== 1 ||
            found[0]?.source !== source ||
            resolvedPath(found[0]?.sourceInfo.path ?? '') !==
              resolvedPath(path ?? '')
          )
            throw new Error('named skill or extension not loaded exactly once')
        }
        if (result.exitCode !== 0) throw new Error('listing failed')
        return resolvedPath(join(pkg, 'skills/pi-crust/SKILL.md'))
      }),
  }),
  stage: (workspace) => ({ status: 'ok', data: workspace }),
  sessionArgs: (input) => [
    '--mode',
    'json',
    ...resources(input.workspace.skillPackage),
    '--model',
    input.model,
    `/crust ${input.request}`,
  ],
  transcript: parsePi,
}
