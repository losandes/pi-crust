/**
 * Types shared by the read-only server and the Vue client.
 *
 * Every interface mirrors a table in crust.db one-for-one (see
 * references/observability.md). Nothing here is derived state: activityRun durations,
 * session progress and lane layout are computed in the UI, never stored.
 */

/**
 * sessions.status — a run is running until it earns success.
 *
 * `waiting` means it stopped at a gate and will not move until a person
 * answers. It has been written by the factory since gates existed and was
 * missing here, so every component that switched on this type had no case
 * for the one state that needs the reader.
 */
export const SESSION_STATUSES = [
  'running',
  'waiting',
  'stopped',
  'success',
  'fail',
] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]

/** activityRuns.status — queued only for manifest-declared activityRuns not yet entered. */
export type ActivityRunStatus =
  | 'queued'
  | 'running'
  | 'success'
  | 'fail'
  /** Succeeded once, then replaced by a later run of the same Activity. */
  | 'superseded'

/** activityRuns.kind — decides which lane a block renders in. */
export type ActivityRunKind = 'engineer' | 'code' | 'agent'

/** events.type — the ten types the tracer emits. */
export type EventType =
  | 'activity_run_start'
  | 'activity_run_end'
  | 'agent_start'
  | 'agent_end'
  | 'tool_call'
  /** A passage of an agent's thinking or prose, keyed to the turn that produced it. */
  | 'narration'
  | 'handoff'
  /** What a activityRun was OBSERVED to write, as opposed to what it reported. */
  | 'artifacts'
  /** A question put to a finished Activity Run, and its answer. */
  | 'consult'
  | 'gate_pass'
  | 'gate_fail'
  | 'log'
  /** A run sent back to an activity, by overwrite or by branch. */
  | 'steer'
  | 'error'

export interface Session {
  /** Display locations set by browser fetchers; the server never sends these. */
  repository_location?: string
  workspace_location?: string
  /** Display locations set by browser fetchers; the server never sends these. */
  workspace_label?: string
  repository_root?: string
  repository?: string
  run_id: string
  /** Stage(s) or lifecycle(s) that ran this session, e.g. "plan + build". */
  lifecycle: string | null
  request: string | null
  status: SessionStatus | null
  engineer: string | null
  started_at: string | null
  ended_at: string | null
  total_tokens: number | null
  total_cost: number | null
  /** 1 once archived out of the review list. Review state, not run state. */
  archived: number | null
  /**
   * The working tree the run executed in, and the branch it started on.
   *
   * Null on a row written before the factory recorded it, and that has to
   * read as UNKNOWN rather than as the observer's own tree — the wrong answer
   * that looks right whenever there is only one tree.
   */
  workspace_root: string | null
  branch: string | null
  /** --name, verbatim. Rendered instead of `lifecycle` when a session has one. */
  name: string | null
  /**
   * Which watched workspace this row came from — the label, not the path.
   *
   * Set by the server when it merges several trees, so it is intrinsic (it is
   * which database answered) rather than a column that can disagree with
   * where the run actually is.
   */
  workspace: string
}

/** The choice a report made, without its findings or reason. */
export type RegressionMark = Readonly<{
  rejected: boolean
  to: string
}>

/**
 * A session row with its activityRuns embedded, so the L1 table draws the
 * mini-progress dots without a second request per row.
 */
export interface SessionSummary extends Session {
  /** Blocks derived from exhausted returns, never persisted Activity Run rows. */
  exhaustedReturns: ActivityRun[]
  /** IDs of replaced attempts that failed. */
  failedAttempts: string[]
  /** Failed task blocks derived from task events or historical gate verdicts. */
  failedTasks: ActivityRun[]
  /** Keyed by activity_run_id; report choices without their text. */
  regressions: Record<string, RegressionMark>
  /** Full activityRun rows, ordered by seq — one dot each. */
  activityRuns: ActivityRun[]
  activity_run_count: number
  /**
   * The session's agents, same shape and merge rules as SessionDetail.agents —
   * so an L1 card can color its per-agent dots without a request per card.
   */
  agents: AgentSession[]
}

export interface ActivityRun {
  activity_run_id: string
  run_id: string
  seq: number | null
  name: string | null
  kind: ActivityRunKind | null
  owner: string | null
  description: string | null
  status: ActivityRunStatus | null
  error: string | null
  started_at: string | null
  ended_at: string | null
}

export interface Event {
  /** SQLite rowid — the polling cursor. Monotonic, insertion-ordered. */
  rowid: number
  event_id: string
  run_id: string
  activity_run_id: string | null
  /** Span nesting: an agent activityRun expands into its tool-call children. */
  parent_id: string | null
  type: EventType | null
  name: string | null
  /** Raw JSON string as written by the tracer; parse at the point of display. */
  payload_json: string | null
  tokens: number | null
  started_at: string | null
  ended_at: string | null
}

export interface Envelope {
  envelope_id: string
  run_id: string
  activity_run_id: string | null
  agent: string | null
  /** Name of the data_types model the response was parsed against. */
  output_type: string | null
  payload_json: string | null
  /** SQLite integer boolean. */
  valid: number | null
  created_at: string | null
}

export interface GateResult {
  id: number
  run_id: string
  activity_run_id: string | null
  gate: string | null
  /** SQLite integer boolean. */
  passed: number | null
  /** JSON array of violation strings; "[]" on a pass. */
  violations_json: string | null
  /**
   * JSON array of GateCheck — the per-item evidence behind the verdict, so a
   * green gate can say WHAT it verified rather than only that it passed.
   * Null on rows written before the tracer recorded checks; those are not
   * backfilled, so fall back to the verdict alone.
   */
  checks_json: string | null
  created_at: string | null
}

/** One item a gate inspected — the parsed element of `checks_json`. */
export interface GateCheck {
  item: string
  ok: boolean
  note: string
}

/** agent_sessions — the queryable mirror of agent_map.json. Supplies lane labels (`name · model`). */
export interface AgentSession {
  run_id: string
  agent: string
  coding_agent: string | null
  model: string | null
  session_id: string | null
  /**
   * The lane colour the run recorded. The UI shows the currently configured
   * colour when there is one, then this, then its own palette. Null on dbs
   * written by a tracer predating the column, and on agents with no configured
   * colour.
   */
  color: string | null
  /**
   * How full the agent's context window was after its last turn, and the
   * model's ceiling. Null on dbs predating the columns and on an agent still
   * running — the lane draws no bar rather than a misleading empty one.
   */
  context_tokens: number | null
  context_window: number | null
  created_at: string | null
  last_used_at: string | null
}

// ── payload_json shapes ──────────────────────────────────────────────────────
// events.payload_json is stored as a string. These are the parsed shapes for
// the two payloads the UI renders; every field is optional because the tracer
// writes what the coding agent reported, which varies by agent and by version.

/** Parsed `agent_start` payload — the live source of a lane's label and color. */
export interface AgentStartPayload {
  model?: string
  thinking?: string
  session_id?: string
  color?: string
  coding_agent?: string
  purpose?: string
  /** Tool allowlist; null means all tools. Absent on pre-config-payload rows. */
  tools?: string[] | null
  harness_engineering?: string[]
}

/**
 * Tokens and dollars per component for one agent activityRun, summed across every
 * send it made (a retried activityRun paid more than once). Mirrors pi's `usage`:
 * `input_tokens` EXCLUDES cache reads, which bill at their own rate.
 */
export interface UsageBreakdown {
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  /**
   * Thinking tokens — the reasoning SHARE of `output_tokens`, not a fifth
   * component. Billed at the output rate; adding it to the others would
   * double-count. Absent (undefined) on runs predating the field.
   */
  reasoning_tokens?: number
  total_tokens: number
  input_cost: number
  output_cost: number
  cache_read_cost: number
  cache_write_cost: number
  total_cost: number
}

/** Parsed `agent_end` payload — closes out a call with its cost and context use. */
export interface AgentEndPayload {
  cost?: number
  /** Absent on runs predating the breakdown; `cost` alone survives there. */
  usage?: UsageBreakdown
  /** Window occupancy after the final turn, and the model's ceiling. */
  context_tokens?: number
  context_window?: number
}

/**
 * Parsed `tool_call` payload — one event per real tool call, emitted when the
 * tool returns. `result_snippet` and `duration_ms` are absent when the coding
 * agent never reported a result.
 */
export interface ToolCallPayload {
  tool?: string
  tool_call_id?: string
  args?: Record<string, unknown>
  result_snippet?: string
  ok?: boolean
  duration_ms?: number
  agent?: string
}

// ── API responses ────────────────────────────────────────────────────────────

/** GET /api/sessions */
export type SessionsResponse = SessionSummary[]

/** GET /api/sessions/:run_id */
/**
 * What actually moved through a session, summed across every agent.
 *
 * Deliberately NOT the billed total: `sessions.total_tokens` also counts every
 * cached re-read, which is the same context charged again on each turn.
 */
export interface SessionUsage {
  /** Raw prompt tokens read for the first time: new input + cache writes. */
  read: number
  /** Tokens generated. Each produced exactly once, so this needs no adjusting. */
  written: number
}

export interface SessionDetail {
  imported_from: string
  imported_by: string[]
  session: Session
  /**
   * This run's handoff directory, resolved absolute. Server-computed from
   * the pointer `--handoff` may have written, never a database column —
   * `session` never carries it.
   */
  handoff_dir: string
  /** Derived from agent_end payloads, so historical runs have it too. */
  usage: SessionUsage
  /** Ordered by seq. */
  activityRuns: ActivityRun[]
  /**
   * One entry per agent that has run OR is running under this run_id — lane
   * labels come from here. Finished agents come from the agent_sessions table;
   * an agent still in flight has no row there yet, so its entry is built from
   * its agent_start event (coding_agent is null until it finishes).
   */
  agents: AgentSession[]
}

/**
 * GET /api/sessions/:run_id/events?after=<rowid>&limit=500
 *
 * Poll with `after` = the cursor from the previous response. `cursor` is the
 * highest rowid in this page (or the `after` you sent, when the page is empty),
 * so it can be fed straight back in. `has_more` means the page hit the limit.
 */
export interface EventsPage {
  events: Event[]
  cursor: number
  has_more: boolean
}

/**
 * GET /api/sessions/:run_id/agents/:agent/prompts
 *
 * The exact compiled prompts sent to an agent, read from
 * `{data_dir}/sessions/{run_id}/{agent}/prompts/`. These live only as files —
 * the db has no copy. Either field is null when that file isn't on disk, which
 * is the normal state for an agent that never ran in this session, so a 200
 * with two nulls is a valid answer rather than an error.
 */
export interface AgentPrompts {
  system: string | null
  user: string | null
}

/** Alias matching the naming of the other endpoint payloads. */
export type PromptsResponse = AgentPrompts

/**
 * GET /api/sessions/:run_id/decision-request
 *
 * The question a waiting run is asking, as the gate wrote it. Absence is
 * normal rather than exceptional — most runs are not at a gate — so it is a
 * discriminated flag and not a nullable body: the client asks whether there
 * is a question, not whether a string happens to be empty.
 */
export type DecisionRequest =
  | { present: true; markdown: string }
  | { present: false }

/** GET /api/sessions/:run_id/envelopes */
export type EnvelopesResponse = Envelope[]

/** GET /api/sessions/:run_id/gates */
export type GatesResponse = GateResult[]

/** GET /api/health */
export type HealthResponse = Readonly<{
  ok: boolean
  db: string
  journal_mode: string
  sessions: number
  poll_ms: number
  redact_paths: boolean
  home_dir: string
  /** Every watched tree, including any that could not be opened. */
  workspaces: WorkspaceInfo[]
}>

/** One watched working tree, as the UI sees it. */
export interface WorkspaceInfo {
  /** URL-safe, unique within one server. Addresses the workspace in the API. */
  label: string
  /** The working tree itself, which is what a developer recognises. */
  root: string
  db: string
  /** False when the database is missing or unreadable; `error` says why. */
  available: boolean
  error?: string
  sessions: number
}

/** GET /api/workspaces */
export type WorkspacesResponse = WorkspaceInfo[]

/** One document in a run's handoff directory, as the listing sees it. */
export interface HandoffFile {
  /** Relative to the session directory: `context_handoff/design.md`. */
  path: string
  bytes: number
  modified_at: string
  /** The document's own first heading, or empty when it has none. */
  title: string
}

/** GET /api/sessions/:run_id/handoff */
export type HandoffResponse = HandoffFile[]

export interface ApiError {
  error: string
}
