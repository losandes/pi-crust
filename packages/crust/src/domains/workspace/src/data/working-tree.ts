/**
 * Working-tree fingerprints and paths changed in history for permission enforcement.
 */

import { contentDigest } from './content-digest'
import { gitOutput } from './git'
import type { TRoots } from './roots'
import { fromGit, normaliseFromGit } from './roots'

export type TTreeSnapshot = Readonly<Record<string, string>>

/**
 * The records of a `-z` listing.
 *
 * Git's line output C-quotes a name that holds a non-ASCII byte, a tab, a
 * newline, a double quote or a backslash, and the quoted spelling names no
 * file. `-z` output is verbatim and NUL-terminated.
 */
const records = (output: string): readonly string[] =>
  output.split('\0').filter((record) => record !== '')

/** One `--numstat --no-renames -z` record: added, removed, then the path. */
const NUMSTAT_RECORD = /^([^\t]*)\t([^\t]*)\t([\s\S]+)$/

export const historyPaths =
  (roots: TRoots) =>
  (from: string, to: string): readonly string[] =>
    from === '' || to === '' || from === to
      ? []
      : records(
          gitOutput(
            ['diff', '--name-only', '--no-renames', '-z', from, to, '--'],
            roots.vcsRoot,
          ),
        ).map((path) => normaliseFromGit(roots, path))

const trackedFingerprint = (
  roots: TRoots,
  printed: string,
  counts: string,
): string => {
  const digest = contentDigest(fromGit(roots, printed))
  return digest === undefined ? counts : `${counts}:${digest}`
}

const untrackedFingerprint = (roots: TRoots, printed: string): string => {
  const digest = contentDigest(fromGit(roots, printed))
  return digest === undefined ? 'untracked' : `untracked:${digest}`
}

/**
 * Fingerprint every path the working tree currently differs on.
 *
 * Tracked files carry `<added>,<removed>:<sha256>`: their numstat counts
 * against `HEAD`, then the SHA-256 of their working-tree bytes, so a rewrite
 * of an already-dirty file registers as a change whatever its line counts. A
 * tracked path whose bytes cannot be read as a file (deleted, a submodule, a
 * symbolic link to a directory or to nothing) carries the counts alone.
 * Untracked files carry `untracked:<sha256>` of
 * their bytes, or `untracked` when those bytes cannot be read. Gitignored
 * paths never appear, which is why the session runtime under `data_dir` — where
 * handoff files legitimately land — needs no special case.
 *
 * `git diff HEAD --numstat` and `git ls-files --others --exclude-standard`
 * both print paths relative to the VCS root, whatever `cwd` they are given —
 * so every path is normalised through `roots` before it is returned, rather
 * than left for each of this snapshot's six consumers to reinterpret on its
 * own. The result is workspace-relative for a path inside the workspace,
 * which is what makes the ordinary case — `roots.workspaceRoot ===
 * roots.vcsRoot` — read exactly as it did before this normalisation existed.
 * See specs/todos/FIX-WORKSPACE-AND-VCS-ROOTS.md.
 */
export const snapshotTree = (roots: TRoots): TTreeSnapshot => {
  const tracked = records(
    gitOutput(
      ['diff', 'HEAD', '--numstat', '--no-renames', '-z'],
      roots.vcsRoot,
    ),
  ).flatMap((record) => {
    const [, added = '', removed = '', path = ''] =
      NUMSTAT_RECORD.exec(record) ?? []
    return path === ''
      ? []
      : [
          [
            normaliseFromGit(roots, path),
            trackedFingerprint(roots, path, `${added},${removed}`),
          ] as const,
        ]
  })
  const untracked = records(
    gitOutput(
      ['ls-files', '--others', '--exclude-standard', '-z'],
      roots.vcsRoot,
    ),
  ).map(
    (path) =>
      [
        normaliseFromGit(roots, path),
        untrackedFingerprint(roots, path),
      ] as const,
  )
  return Object.fromEntries([...tracked, ...untracked])
}

/*
 * There is no `deletePath` here, and there must not be one.
 *
 * It existed to unlink an untracked file an agent was thought to have
 * introduced, and "thought to have" is the whole problem: a developer
 * creating a file in their own tree while a run works is indistinguishable
 * from an agent doing it, and deleting the wrong one leaves nothing to
 * recover from — no commit, no stash, no index entry. The tree is the
 * developer's; pi-crust reports what it sees in it.
 */
