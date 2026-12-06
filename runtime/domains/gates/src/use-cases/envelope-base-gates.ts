/**
 * Gates over what an envelope CLAIMED — never over a guess.
 *
 * A gate is `gate(envelope, run) -> TGateReport`, one check per item it looked
 * at. Violations are derived from the failed checks and sent back to the SAME
 * agent session as a correction. Every check is recorded either way, so a green
 * gate says WHAT it verified instead of only that it passed.
 */

import { isAbsolute, join } from 'node:path'
import { safeParseSettlement } from '../../../../../lib/typedefs'
import type { TGate, TGateReport, TRun } from '../../../../lib/contracts'
import {
  addCheck,
  emptyReport,
  WARNING_EVENT,
  warningPayload,
} from '../../../../lib/contracts'
import { fileExists, humanSize, isFile, readText } from '../../../../lib/system'
import { resolveClaim } from '../../../workspace'

/**
 * Resolve a claimed path against the repository the run is about, not the
 * orchestrator's own cwd — workspace-first (the behaviour commit `49b2ab0`
 * landed), then VCS-root-wide (what this spec adds).
 *
 * `run.repoRoot` is the directory every agent was actually spawned to work
 * in; absent on a TRun built without one, as a test double might, this falls
 * back to `process.cwd()` and treats the VCS root as equal to it, which is
 * the honest answer for a tree this function knows nothing else about.
 *
 * A resolved claim is reported as this gate's `note`, naming which root
 * answered (1.3.2). A claim that resolves only against the VCS root also
 * raises a warning naming the path (1.3.3) — never a failure, because a
 * monorepo workspace may legitimately own work that lives above it.
 */
export const resolveClaimedPath = (
  run: TRun,
  path: string,
): Readonly<{ target: string; note: string }> => {
  const workspaceRoot = run.repoRoot || process.cwd()
  const vcsRoot = run.vcsRoot || workspaceRoot
  const resolved = resolveClaim({ workspaceRoot, vcsRoot }, path)
  if (resolved === undefined) {
    return {
      target: isAbsolute(path) ? path : join(workspaceRoot, path),
      note: '',
    }
  }
  if (resolved.root === 'vcs' && !isAbsolute(path)) {
    const activityRun = run.activityRuns().at(-1)
    run.tracer.event({
      run_id: run.runId,
      activity_run_id: activityRun?.activity_run_id ?? '',
      type: 'log',
      name: WARNING_EVENT,
      payload: warningPayload({
        kind: 'outside_workspace',
        activities: activityRun === undefined ? [] : [activityRun.params.name],
        activityRunIds:
          activityRun === undefined ? [] : [activityRun.activity_run_id],
        stage: activityRun?.params.name ?? '',
        paths: [path],
        note:
          `resolved against the VCS root at ${vcsRoot}, not the ` +
          `workspace at ${workspaceRoot}`,
      }),
    })
  }

  return {
    target: resolved.path,
    note: resolved.root === 'workspace' ? '(workspace)' : '(vcs)',
  }
}

export const artifactsExist: TGate = {
  name: 'artifacts_exist',
  check: (envelope, run) =>
    envelope.artifacts.reduce<TGateReport>((report, path) => {
      const { target, note } = resolveClaimedPath(run, path)
      return addCheck(
        report,
        path,
        fileExists(target),
        fileExists(target)
          ? `exists, ${humanSize(target)} ${note}`.trim()
          : 'declared artifact does not exist',
      )
    }, emptyReport),
}

export const filesNonEmpty: TGate = {
  name: 'files_non_empty',
  check: (envelope, run) =>
    envelope.artifacts.reduce<TGateReport>((report, path) => {
      const { target } = resolveClaimedPath(run, path)
      // existence is artifactsExist's job
      if (!isFile(target)) {
        return report
      }
      const empty = humanSize(target) === '0B'
      return addCheck(
        report,
        path,
        !empty,
        empty ? 'declared artifact is empty' : humanSize(target),
      )
    }, emptyReport),
}

export const jsonParses: TGate = {
  name: 'json_parses',
  check: (envelope, run) =>
    envelope.artifacts.reduce<TGateReport>((report, path) => {
      const { target } = resolveClaimedPath(run, path)
      if (!(path.endsWith('.json') && fileExists(target))) {
        return report
      }
      const parsed = safeParseSettlement<unknown>(() =>
        JSON.parse(readText(target)),
      )
      return parsed.status === 'ok'
        ? addCheck(
            report,
            path,
            true,
            `parses, ${Array.isArray(parsed.data) ? 'array' : typeof parsed.data}`,
          )
        : addCheck(
            report,
            path,
            false,
            `declared JSON artifact does not parse: ${parsed.error.message}`,
          )
    }, emptyReport),
}
