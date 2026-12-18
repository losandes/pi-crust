#!/usr/bin/env bun
/**
 * confirm-release-check — refuse a release whose commit the repository check
 * has not passed.
 *
 * Usage:
 *     bun tools/confirm-release-check.ts <commit>
 *
 * Exit codes: 0 = confirmed, 1 = not confirmed, 2 = usage error.
 *
 * A release publishes only a commit whose push to its branch passed check.yml;
 * a pull request run does not count. A release also pushes a release commit
 * to that branch, with the workflow's own token, and GitHub starts no workflow
 * for a push made with that token. A release commit therefore never gets a
 * check run of its own, and a release started after another one would find
 * none. So a release commit stands on its parent's check instead, when it
 * changes nothing the check covers: it is authored by the workflow, has one
 * parent, touches only the committed CLI distribution and the package
 * manifests, and changes no manifest field but `version`. Consecutive release
 * commits are followed back, up to MAX_RELEASE_COMMITS.
 */

import { spawnSync } from 'node:child_process'
import { isDeepStrictEqual } from 'node:util'
import {
  fail,
  safeParseSettlement,
  succeed,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'

export const RELEASE_AUTHOR =
  '41898282+github-actions[bot]@users.noreply.github.com'
export const RELEASE_SUBJECT = 'chore(release): '
export const DISTRIBUTION = 'packages/crust/dist/'
export const MANIFESTS: readonly string[] = [
  'packages/crust/package.json',
  'packages/skills/package.json',
]
export const MAX_RELEASE_COMMITS = 10

export type TCommit = Readonly<{
  sha: string
  author: string
  parents: readonly string[]
  subject: string
}>

/** What the confirmation needs to know about the repository and its checks. */
export type TReleaseProbe = Readonly<{
  /** Whether check.yml succeeded on a push of the commit. */
  passed: (sha: string) => TSettlement<boolean>
  commit: (sha: string) => TSettlement<TCommit>
  /** The paths the commit changed relative to its parent. */
  changed: (sha: string, parent: string) => TSettlement<readonly string[]>
  /** The content of a path at a commit. */
  show: (sha: string, path: string) => TSettlement<string>
}>

export type TConfirmation = Readonly<{
  /** The commit check.yml passed on. */
  checked: string
  /** The release commits between the released commit and the checked one. */
  releases: readonly string[]
}>

const manifestSchema = z.record(z.string(), z.unknown())

const withoutVersion = (
  text: string,
): TSettlement<Readonly<Record<string, unknown>>> => {
  const parsed = safeParseSettlement(() =>
    manifestSchema.parse(JSON.parse(text)),
  )
  if (parsed.status === 'error') return parsed
  const { version: _version, ...rest } = parsed.data
  return succeed(rest)
}

const manifestFault =
  (probe: TReleaseProbe, commit: TCommit, parent: string) =>
  (path: string): readonly string[] => {
    const before = probe.show(parent, path)
    const after = probe.show(commit.sha, path)
    if (before.status === 'error' || after.status === 'error')
      return [`${path} is added or removed`]
    const left = withoutVersion(before.data)
    const right = withoutVersion(after.data)
    if (left.status === 'error' || right.status === 'error')
      return [`${path} is not a JSON object`]
    return isDeepStrictEqual(left.data, right.data)
      ? []
      : [`${path} changes a field other than version`]
  }

/**
 * Why the commit is not a release commit; empty when it is one. Settles with
 * an error only when the repository could not be read.
 */
export const releaseFaults =
  (probe: TReleaseProbe) =>
  (commit: TCommit): TSettlement<readonly string[]> => {
    const [parent, ...others] = commit.parents
    if (parent === undefined || others.length > 0)
      return succeed([`it has ${commit.parents.length} parents, not 1`])
    const changed = probe.changed(commit.sha, parent)
    if (changed.status === 'error') return changed
    const outside = changed.data.filter(
      (path) => !(path.startsWith(DISTRIBUTION) || MANIFESTS.includes(path)),
    )
    return succeed([
      ...(commit.author === RELEASE_AUTHOR
        ? []
        : [`its author is ${commit.author}, not ${RELEASE_AUTHOR}`]),
      ...(commit.subject.startsWith(RELEASE_SUBJECT)
        ? []
        : [`its subject does not begin "${RELEASE_SUBJECT}"`]),
      ...(changed.data.length === 0 ? ['it changes no files'] : []),
      ...outside.map((path) => `it changes ${path}`),
      ...changed.data
        .filter((path) => MANIFESTS.includes(path))
        .flatMap(manifestFault(probe, commit, parent)),
    ])
  }

const short = (sha: string): string => sha.slice(0, 7)

/**
 * The commit check.yml passed on for a release of `sha`: `sha` itself, or the
 * nearest ancestor reached through release commits alone.
 */
export const confirmRelease =
  (probe: TReleaseProbe, remaining: number = MAX_RELEASE_COMMITS) =>
  (sha: string): TSettlement<TConfirmation> => {
    const passed = probe.passed(sha)
    if (passed.status === 'error') return passed
    if (passed.data) return succeed({ checked: sha, releases: [] })
    const commit = probe.commit(sha)
    if (commit.status === 'error') return commit
    const faults = releaseFaults(probe)(commit.data)
    if (faults.status === 'error') return faults
    if (faults.data.length > 0)
      return fail(
        new Error(
          `check.yml has not passed on a push of ${short(sha)}, and it is not a release commit: ${faults.data.join('; ')}`,
        ),
      )
    if (remaining === 0)
      return fail(
        new Error(
          `check.yml has not passed on a push of ${short(sha)}, and more than ${MAX_RELEASE_COMMITS} release commits precede it`,
        ),
      )
    const [parent = ''] = commit.data.parents
    const earlier = confirmRelease(probe, remaining - 1)(parent)
    if (earlier.status === 'error') return earlier
    return succeed({
      checked: earlier.data.checked,
      releases: [sha, ...earlier.data.releases],
    })
  }

export type TRun = (
  command: string,
  args: readonly string[],
) => Readonly<{ status: number | null; stdout: string; stderr: string }>

const output =
  (run: TRun) =>
  (command: string, args: readonly string[]): TSettlement<string> => {
    const result = run(command, args)
    return result.status === 0
      ? succeed(result.stdout)
      : fail(
          new Error(
            `${command} ${args.join(' ')} failed: ${result.stderr.trim()}`,
          ),
        )
  }

/** Answers the probe with git in the working directory and gh for `repository`. */
export const liveProbe = (run: TRun, repository: string): TReleaseProbe => {
  const read = output(run)
  return {
    passed: (sha) => {
      const runs = read('gh', [
        'run',
        'list',
        '--repo',
        repository,
        '--workflow',
        'check.yml',
        '--commit',
        sha,
        '--event',
        'push',
        '--status',
        'success',
        '--json',
        'databaseId',
        '--jq',
        'length',
      ])
      return runs.status === 'ok' ? succeed(runs.data.trim() !== '0') : runs
    },
    commit: (sha) => {
      const shown = read('git', [
        'show',
        '--no-patch',
        '--format=%H%n%ae%n%P%n%s',
        sha,
      ])
      if (shown.status === 'error') return shown
      const [full = '', author = '', parents = '', subject = ''] =
        shown.data.split('\n')
      return succeed({
        sha: full,
        author,
        parents: parents.split(' ').filter((parent) => parent !== ''),
        subject,
      })
    },
    changed: (sha, parent) => {
      const names = read('git', ['diff', '--name-only', '-z', parent, sha])
      return names.status === 'ok'
        ? succeed(names.data.split('\0').filter((path) => path !== ''))
        : names
    },
    show: (sha, path) => read('git', ['show', `${sha}:${path}`]),
  }
}

export type TConfirmDeps = Readonly<{
  probe: TReleaseProbe
  out: (line: string) => unknown
  err: (line: string) => unknown
}>

export const main =
  (deps: TConfirmDeps) =>
  (argv: readonly string[]): number => {
    const [sha, ...rest] = argv
    if (sha === undefined || rest.length > 0) {
      deps.err('usage: confirm-release-check.ts <commit>')
      return 2
    }
    const confirmed = confirmRelease(deps.probe)(sha)
    if (confirmed.status === 'error') {
      deps.err(
        `::error::${confirmed.error.message}; wait for check.yml, or fix it, then publish the release again`,
      )
      return 1
    }
    const { checked, releases } = confirmed.data
    deps.out(
      releases.length === 0
        ? `check.yml passed on a push of ${short(checked)}`
        : `check.yml passed on a push of ${short(checked)}; release commits ${releases.map(short).join(', ')} change only the distribution and manifest versions`,
    )
    return 0
  }

export const liveRun: TRun = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  }
}

if (import.meta.main)
  process.exitCode = main({
    probe: liveProbe(liveRun, process.env.GITHUB_REPOSITORY ?? ''),
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  })(process.argv.slice(2))
