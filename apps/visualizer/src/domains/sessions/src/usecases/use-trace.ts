import { useCallback, useEffect, useState } from 'react'
import type {
  ActivityRun,
  AgentSession,
  Envelope,
  GateResult,
} from '@/domains/activity-runs'
import {
  byStart,
  fetchEnvelopes,
  fetchGates,
} from '@/domains/activity-runs/trace'
import type { EventRow } from '@/domains/events'
import { fetchEvents } from '@/domains/events'
import { startPolling, usePollInterval } from '@/lib/polling'
import { fetchSession } from '../io/fetch-session'
import type { Session, SessionUsage } from '../typedefs/session'

/**
 * Envelopes and gates only gain rows around activityRun and agent boundaries, so
 * they are refetched on those events rather than twice a second.
 */
const SIDE_TABLE_TYPES = new Set([
  'gate_pass',
  'gate_fail',
  'handoff',
  'agent_end',
  'activity_run_end',
  'error',
])

export type TTrace = Readonly<{
  importedFrom: string
  importedBy: readonly string[]
  session: Session | undefined
  /** This run's handoff directory, resolved absolute by the server. */
  handoffDir: string | undefined
  activityRuns: readonly ActivityRun[]
  agents: readonly AgentSession[]
  usage: SessionUsage
  events: readonly EventRow[]
  envelopes: readonly Envelope[]
  gates: readonly GateResult[]
  error: string | undefined
  loaded: boolean
  nowMs: number
}>

const EMPTY_USAGE: SessionUsage = { read: 0, written: 0 }

/**
 * One run's complete state, tailed live.
 *
 * Events arrive by rowid cursor and accumulate; everything else is replaced
 * wholesale each tick. The cursor lives in a ref rather than state because
 * advancing it must not itself cause a render — it is bookkeeping about what
 * has been read, not something the screen shows.
 */
export type TUseTraceDeps = Readonly<{
  fetchSession: typeof fetchSession
  fetchEvents: typeof fetchEvents
  fetchEnvelopes: typeof fetchEnvelopes
  fetchGates: typeof fetchGates
}>

export const createUseTrace =
  (deps: TUseTraceDeps) =>
  (runId: string, workspace?: string): TTrace => {
    const intervalMs = usePollInterval()
    const [trace, setTrace] = useState<TTrace>({
      session: undefined,
      importedFrom: '',
      importedBy: [],
      handoffDir: undefined,
      activityRuns: [],
      agents: [],
      usage: EMPTY_USAGE,
      events: [],
      envelopes: [],
      gates: [],
      error: undefined,
      loaded: false,
      nowMs: Date.now(),
    })

    /*
     * The poll's bookkeeping belongs to ONE effect instance, not to the hook.
     *
     * As refs, the cursor and the in-flight flag were shared across instances,
     * and React mounts every effect twice in development. The second instance
     * reset the cursor, found the first instance's `inflight` still true and
     * returned; the first then paged to the end, advanced the shared cursor, and
     * threw its results away because it was no longer alive. From then on the
     * poll asked for events after a cursor nothing would ever follow.
     *
     * On a LIVE run that healed itself — new events kept arriving past the
     * cursor. On a FINISHED one it did not: the trace stayed empty forever, so
     * the narration pane said "nothing recorded" about a activityRun with 23 rows in
     * the database.
     */
    const poll = useCallback(
      (runIdForPoll: string, workspaceForPoll?: string) => {
        // Bindings rather than a record, so advancing the cursor is a new value
        // in this closure rather than an edit to an object somebody else holds.
        let cursor = 0
        let inflight = false
        let loaded = false
        return async (live: () => boolean) => {
          const runId = runIdForPoll
          // Carried on every request of the tick, so a run cannot be read from one
          // tree and its events from another.
          const workspace = workspaceForPoll
          if (inflight) return
          inflight = true
          // biome-ignore lint/plugin/no-intermediate-try-catch: this IS the boundary — one tick spans a session read, a paged event read and two side-table reads, and whichever of them fails is the message this panel shows instead of a trace
          try {
            const detail = await deps.fetchSession(runId, workspace)

            let tickCursor = cursor
            let fresh: readonly EventRow[] = []
            let hasMore = true
            while (hasMore) {
              // Cursor pagination is inherently sequential: each request needs the
              // previous cursor.
              const page = await deps.fetchEvents(
                runId,
                tickCursor,
                1000,
                workspace,
              )
              tickCursor = Math.max(tickCursor, page.cursor)
              fresh = [...fresh, ...page.events]
              hasMore = page.has_more
            }

            const boundaryCrossed = fresh.some(
              (event) =>
                event.type !== null && SIDE_TABLE_TYPES.has(event.type),
            )
            /*
             * A fixed pair where both values are required: if either side table
             * cannot be read, the panel has nothing partial to show, and the catch
             * below surfaces it as the API error it is.
             */
            const sideTables =
              !loaded || boundaryCrossed
                ? // biome-ignore lint/plugin: fixed tuple, both values required
                  await Promise.all([
                    deps.fetchEnvelopes(runId, workspace),
                    deps.fetchGates(runId, workspace),
                  ])
                : undefined

            if (!live()) return
            loaded = true
            cursor = tickCursor
            setTrace((previous) => ({
              session: detail.session,
              importedFrom: detail.imported_from,
              importedBy: detail.imported_by,
              handoffDir: detail.handoff_dir,
              activityRuns: detail.activityRuns.toSorted(byStart),
              agents: detail.agents,
              usage: detail.usage,
              events:
                fresh.length > 0
                  ? [...previous.events, ...fresh]
                  : previous.events,
              envelopes: sideTables?.[0] ?? previous.envelopes,
              gates: sideTables?.[1] ?? previous.gates,
              error: undefined,
              loaded: true,
              nowMs: Date.now(),
            }))
          } catch (cause) {
            if (!live()) return
            setTrace((previous) => ({
              ...previous,
              error: cause instanceof Error ? cause.message : String(cause),
            }))
          } finally {
            inflight = false
          }
        }
      },
      [],
    )

    useEffect(() => {
      let alive = true
      const live = () => alive
      // One tick function per mount, with its own cursor.
      const tick = poll(runId, workspace)

      const stop = startPolling(() => void tick(live), intervalMs)
      return () => {
        alive = false
        stop()
      }
    }, [poll, runId, workspace, intervalMs])

    return trace
  }

export const useTrace = createUseTrace({
  fetchSession,
  fetchEvents,
  fetchEnvelopes,
  fetchGates,
})
