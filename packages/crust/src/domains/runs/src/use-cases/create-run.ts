/**
 * The Run: config + run_id + agent map + tracer + console, bound once.
 *
 * Every number a run accumulates lives in this closure. Nothing outside it
 * holds a mutable record, so no layer can be handed a value and change it.
 */

import { isAbsolute, join, resolve } from 'node:path'
import {
  resolveRunDirectory,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import type {
  TActivityRun,
  TAgentMapEntry,
  TPiCrustConfig,
  TRun,
  TTracer,
} from '../../../../lib/contracts'
import { TRUST_DEFAULT } from '../../../../lib/contracts'
import {
  ensureDir,
  fileExists,
  readText,
  writeText,
} from '../../../../lib/system'
import { resolveDataPaths, vcsRoot } from '../../../workspace'
import { createConsole } from './report-to-console'

export type TCreateRunParams = Readonly<{
  cfg: TPiCrustConfig
  runId: string
  tracer: TTracer
  engineer: string
  /**
   * Absolute root of the codebase this run works in.
   *
   * Stated by the caller and never discovered here. `startSession` passes the
   * root it found from the process's current directory; a test passes its own
   * scratch directory, or names the checkout itself when the checkout is what
   * it means.
   */
  workspaceRoot: string
  /** activityRun names already successful in this session; empty unless resuming */
  resume?: ReadonlySet<string>
  /** echo agent narration to the terminal (`--stream`); off unless watched */
  stream?: boolean
  /** how much the agents may decide for themselves, 0-100 */
  trust?: number
  /** absolute; defaults to join(sessionDir, 'context_handoff') */
  handoffDir?: string
  sessionDir?: string
}>

const statedRoot = (root: string): string => {
  if (typeof root !== 'string' || !isAbsolute(root)) {
    throw new Error(
      `createRun needs an absolute workspaceRoot and was given ${JSON.stringify(root)}. ` +
        "A run is rooted where its caller states, never at the process's current directory.",
    )
  }
  return resolve(root)
}

export const createRun = (params: TCreateRunParams): TRun => {
  const { cfg, runId, tracer, engineer } = params
  // Stated by the caller and resolved once, here, rather than wherever a
  // consumer happens to need it: a worktree switched mid-run would make two
  // calls at different moments disagree, and a root that changes underneath a
  // comparison is worse than one that is wrong consistently.
  const workspaceRoot = statedRoot(params.workspaceRoot)
  const { dataDir, db } = resolveDataPaths(cfg, workspaceRoot)
  const sessionDir = ensureDir(
    params.sessionDir ??
      resolveRunDirectory({ dbPath: db, sessionsDir: sessionsDirIn(dataDir) })(
        runId,
      ),
  )
  const contextHandoffDir = ensureDir(
    params.handoffDir ?? join(sessionDir, 'context_handoff'),
  )
  const agentMapPath = join(sessionDir, 'agent_map.json')

  let activityRuns: readonly TActivityRun[] = []
  let tokens = 0
  let cost = 0
  // Names whose one resume replay has been used. Reassigned, never mutated,
  // like every other number this closure keeps.
  let replayed: ReadonlySet<string> = new Set<string>()
  const resume: ReadonlySet<string> = params.resume ?? new Set<string>()
  // A joined run continues the sequence rather than restarting at 1.
  let seq = tracer.maxActivityRunSeq(runId)
  let agentMap: Record<string, TAgentMapEntry> = fileExists(agentMapPath)
    ? (JSON.parse(readText(agentMapPath)) as Record<string, TAgentMapEntry>)
    : {}

  return {
    cfg,
    runId,
    tracer,
    console: createConsole(tracer, runId),
    engineer,
    stream: params.stream ?? false,
    trust: params.trust ?? TRUST_DEFAULT,
    repoRoot: workspaceRoot,
    vcsRoot: vcsRoot(workspaceRoot),
    sessionDir,
    contextHandoffDir,
    resume,

    claimResume: (name) => {
      if (!resume.has(name) || replayed.has(name)) {
        return false
      }
      replayed = new Set([...replayed, name])

      return true
    },

    activityRuns: () => activityRuns,

    recordActivityRun: (activityRun) => {
      activityRuns = [...activityRuns, activityRun]
    },

    updateActivityRun: (activityRunId, patch) => {
      const existing = activityRuns.find(
        (activityRun) => activityRun.activity_run_id === activityRunId,
      )
      if (existing === undefined) {
        throw new Error(`no such activityRun on this run: ${activityRunId}`)
      }
      const updated: TActivityRun = { ...existing, ...patch }
      activityRuns = activityRuns.map((activityRun) =>
        activityRun.activity_run_id === activityRunId ? updated : activityRun,
      )
      return updated
    },

    nextSeq: () => {
      seq += 1
      return seq
    },

    tokens: () => tokens,
    cost: () => cost,

    // run totals mirror what the tracer accumulates in sqlite
    addUsage: (spentTokens, spentCost) => {
      tokens += spentTokens
      cost += spentCost
      tracer.sessionAddUsage(runId, spentTokens, spentCost)
    },

    agentMap: () => ({ ...agentMap }),

    saveAgentMap: (agent, entry) => {
      agentMap = { ...agentMap, [agent]: entry }
      writeText(agentMapPath, `${JSON.stringify(agentMap, null, 2)}\n`)
    },
  }
}
