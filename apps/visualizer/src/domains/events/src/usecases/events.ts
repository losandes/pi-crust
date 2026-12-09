import { safeParseSettlement, settledOr } from '@polyn/pi-crust-core/typedefs'
import { agentRole, paletteColor } from '@/lib/palette'
import type {
  AgentStartPayload,
  EventRow,
  ToolCallPayload,
} from '../typedefs/event'

// ── Event dot colors ─────────────────────────────────────────────────────────
// One color per event type, shared by the session-card timelines and the activityRun
// detail list. gate_fail reads as an error signal on purpose.

export const EVENT_DOT_COLORS: Record<string, string> = {
  agent_start: '#c89bff',
  tool_call: '#5ad2dd',
  handoff: '#94a3ff',
  agent_end: '#4ade80',
  error: '#ff6f67',
  gate_fail: '#ff6f67',
}

export function dotColor(type: string | null): string | null {
  if (!type) return null
  return EVENT_DOT_COLORS[type] ?? null
}

// ── Agent lane colors ────────────────────────────────────────────────────────
// Current configuration, then the run's recorded colour, then its agent_start
// payload, then a role by position. A blank colour at any step counts as absent.
//
// The value is a theme ROLE such as `amber`, not a colour — see lib/palette.
// A database written before roles existed holds hex, which still resolves,
// and one written before the column existed holds nothing, which falls back.

export type TAgentColors = Readonly<{
  /** What configuration gives this name now. */
  current: string | undefined
  /** What the run recorded for it. */
  recorded: string | undefined
  /** What its `agent_start` announced. */
  announced: string | undefined
}>

export const agentColor = (colors: TAgentColors, index: number): string =>
  agentRole(
    [colors.current, colors.recorded, colors.announced]
      .map((color) => color?.trim())
      .find((color) => color),
    index,
  )

/**
 * A lane colour at some alpha, resolved against the theme.
 *
 * Named `hexAlpha` historically; it now takes a role as readily as a hex,
 * and the role is what re-themes. Kept as the single way a component asks
 * for "this lane, faded", so no component has to know which it was given.
 */
export function hexAlpha(color: string, alpha: number): string {
  return paletteColor(color, alpha)
}

// ── Payload parsing ──────────────────────────────────────────────────────────

export function parsePayload(
  raw: string | null | undefined,
): Record<string, unknown> | null {
  if (!raw) return null
  // A legacy or truncated payload renders raw rather than failing the view.
  const parsed = settledOr<unknown>(
    safeParseSettlement(() => JSON.parse(raw) as unknown),
    undefined,
  )
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null
}

export function parseToolCall(e: Readonly<EventRow>): ToolCallPayload | null {
  const payload = parsePayload(e.payload_json)
  if (!payload || typeof payload.tool !== 'string') return null
  return payload as ToolCallPayload
}

export function parseAgentStart(
  e: Readonly<EventRow>,
): AgentStartPayload | null {
  return parsePayload(e.payload_json) as AgentStartPayload | null
}

// Args keys most likely to BE the call, in priority order — a bash command, a
// file path, a search pattern. Used to build the one-line label.
const ARG_LABEL_KEYS = [
  'command',
  'cmd',
  'file_path',
  'path',
  'pattern',
  'query',
  'url',
  'prompt',
  'description',
]

const LABEL_MAX = 160

function oneLine(value: string): string {
  const flat = value.replaceAll(/\s+/g, ' ').trim()
  return flat.length > LABEL_MAX ? `${flat.slice(0, LABEL_MAX)}…` : flat
}

/** One-line summary of a tool's args: the call itself, not a JSON dump. */
export function argsSummary(args: Record<string, unknown> | undefined): string {
  if (!args) return ''
  for (const key of ARG_LABEL_KEYS) {
    const v = args[key]
    if (typeof v === 'string' && v.trim() !== '') return oneLine(v)
  }
  const parts = Object.entries(args)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(
      ([key, v]) => `${key}=${typeof v === 'string' ? v : JSON.stringify(v)}`,
    )
  return oneLine(parts.join(' '))
}

/**
 * Exact-call row label for an event.
 * Rich tool_call → "bash: bun test src". Legacy payloads fall back to
 * the event name plus whatever hint the payload carries.
 */
export function eventLabel(e: Readonly<EventRow>): string {
  if (e.type === 'tool_call') {
    const call = parseToolCall(e)
    if (call?.tool) {
      // New-tracer rows already carry the human label in events.name
      // ("bash: ls -la src") — prefer it over re-deriving.
      if (e.name?.startsWith(call.tool)) return oneLine(e.name)
      const summary = argsSummary(call.args)
      return summary ? `${call.tool}: ${summary}` : call.tool
    }
    const legacy = parsePayload(e.payload_json)
    if (legacy && typeof legacy.pi_event === 'string') {
      return `${e.name ?? 'tool'} ${legacy.pi_event}`
    }
  }
  return e.name ?? e.type ?? ''
}
