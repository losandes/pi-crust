import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TEnvelopeBase, TRun } from '../../../../lib/contracts'
import { violationsOf } from '../../../../lib/contracts'
import {
  artifactsExist,
  diffMatchesClaims,
  filesNonEmpty,
  jsonParses,
} from './claim-gates'

for (const { name, artifacts, content, gate } of [
  {
    name: 'missing artifact',
    artifacts: ['missing.md'],
    content: undefined,
    gate: artifactsExist,
  },
  {
    name: 'empty artifact',
    artifacts: ['empty.md'],
    content: '',
    gate: filesNonEmpty,
  },
  {
    name: 'invalid JSON artifact',
    artifacts: ['broken.json'],
    content: '{broken',
    gate: jsonParses,
  },
]) {
  test(
    [
      `given a report with a ${name}`,
      'when judging its artifact check',
      'it should reject the claim and name the artifact',
    ].join(', '),
    () => {
      // given
      const dir = mkdtempSync(join(tmpdir(), 'crust-artifact-failure-'))
      if (content !== undefined)
        writeFileSync(join(dir, artifacts[0] ?? ''), content)
      try {
        // when
        const actual = gate.check(
          envelopeWithArtifacts(artifacts),
          runWithRepoRoot(dir),
          [],
        )
        // then
        expect(violationsOf(actual)).toHaveLength(1)
        expect(actual.checks[0]).toMatchObject({
          item: artifacts[0],
          ok: false,
        })
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}

for (const gate of [artifactsExist, filesNonEmpty, jsonParses]) {
  test(
    [
      `given no artifacts for ${gate.name}`,
      'when judging the report',
      'it should pass without inventing any item',
    ].join(', '),
    () => {
      // given
      const envelope = envelopeWithArtifacts([])
      // when
      const actual = gate.check(envelope, runWithRepoRoot('/unused'), [])
      // then
      expect(actual.checks).toEqual([])
      expect(violationsOf(actual)).toEqual([])
    },
  )
}

const traced = (): {
  run: TRun
  events: Readonly<Record<string, unknown>>[]
} => {
  const events: Record<string, unknown>[] = []
  const run = {
    runId: 'aaaa1111',
    activityRuns: () => [],
    tracer: {
      event: (input: Readonly<Record<string, unknown>>) => {
        // biome-ignore lint/plugin/no-array-mutation: recording what was filed is the test
        events.push(input)
        return ''
      },
    },
  } as unknown as TRun

  return { run, events }
}

const runWithRoots = (workspaceRoot: string, vcsRoot: string): TRun => {
  const { run } = traced()
  return { ...run, repoRoot: workspaceRoot, vcsRoot } as unknown as TRun
}

const runWithRepoRoot = (repoRoot: string): TRun =>
  runWithRoots(repoRoot, repoRoot)

const envelopeClaiming = (changed: readonly string[]): TEnvelopeBase =>
  ({
    status: 'success',
    summary: 'built it',
    artifacts: [],
    notes_for_next_agent: '',
    changed_files: changed,
  }) as unknown as TEnvelopeBase

const envelopeWithArtifacts = (artifacts: readonly string[]): TEnvelopeBase =>
  ({
    status: 'success',
    summary: 'built it',
    artifacts,
    notes_for_next_agent: '',
    changed_files: [],
  }) as unknown as TEnvelopeBase

const runWithoutRepoRoot = (): TRun => {
  const { run } = traced()
  return run
}

for (const { gate, path, content, claimedAs } of [
  {
    gate: artifactsExist,
    path: 'out/result.txt',
    content: 'done\n',
    claimedAs: 'artifact',
  },
  {
    gate: filesNonEmpty,
    path: 'out/result.txt',
    content: 'done\n',
    claimedAs: 'artifact',
  },
  {
    gate: jsonParses,
    path: 'out/result.json',
    content: '{"ok":true}',
    claimedAs: 'artifact',
  },
  {
    gate: diffMatchesClaims,
    path: 'out/result.txt',
    content: 'done\n',
    claimedAs: 'changed file',
  },
]) {
  test(
    [
      `given ${gate.name} and a ${claimedAs} claimed relative to the run's repository`,
      "when the process's working directory is a subdirectory of that repository",
      'it should check the claim against the repository, not the working directory',
    ].join(', '),
    () => {
      // given
      const repoRoot = mkdtempSync(join(tmpdir(), 'crust-claims-workdir-'))
      mkdirSync(join(repoRoot, 'out'), { recursive: true })
      writeFileSync(join(repoRoot, path), content)
      const subdir = join(repoRoot, 'workdir')
      mkdirSync(subdir)
      const run = runWithRepoRoot(repoRoot)
      const envelope =
        claimedAs === 'artifact'
          ? envelopeWithArtifacts([path])
          : envelopeClaiming([path])
      const was = process.cwd()

      try {
        process.chdir(subdir)
        // when
        const report = gate.check(envelope, run, [])

        // then
        expect(report.checks).toHaveLength(1)
        expect(violationsOf(report)).toHaveLength(0)
      } finally {
        process.chdir(was)
        rmSync(repoRoot, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when a claimed path was deleted during the run but appears in the observed set',
    'it should settle the claim as satisfied, naming it as a deletion',
  ].join(', '),
  () => {
    // given — a repo root WITHOUT the claimed file (it was deleted by the
    // run), but the run's own observed changes name it
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-diff-claims-deleted-'))
    const claimedPath = 'old/removed.txt'

    const run = runWithRepoRoot(repoRoot)
    const envelope = envelopeClaiming([claimedPath])

    // when
    const report = diffMatchesClaims.check(envelope, run, [claimedPath])

    // then — satisfied by observation, not existence, and says so
    expect(violationsOf(report)).toHaveLength(0)
    expect(report.checks[0]?.ok).toBe(true)
    expect(report.checks[0]?.note).toContain('gone from the tree')
    expect(report.checks[0]?.note).toContain('observed as changed by this run')
  },
)

test(
  [
    'given a build report claiming both halves of a move and a file the run never touched',
    'when judging its changed-file claims',
    'it should judge each claim on its own evidence, accepting the destination because it exists and the source because the run observed it, and rejecting only the untouched file',
  ].join(', '),
  () => {
    // given — a repo root containing only the destination of a move; the
    // source no longer exists on disk
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-diff-claims-move-'))
    mkdirSync(join(repoRoot, 'new'), { recursive: true })
    writeFileSync(join(repoRoot, 'new', 'moved.txt'), 'content\n')

    const sourcePath = 'old/moved.txt'
    const destPath = 'new/moved.txt'
    const untouchedPath = 'never/touched.txt'

    const run = runWithRepoRoot(repoRoot)
    const envelope = envelopeClaiming([sourcePath, destPath, untouchedPath])

    // when — the run observed both halves of the move
    const report = diffMatchesClaims.check(envelope, run, [
      sourcePath,
      destPath,
    ])

    // then — only the untouched file lacks evidence
    expect(violationsOf(report)).toHaveLength(1)
    expect(report.checks).toHaveLength(3)
    expect(report.checks.filter((check) => !check.ok)).toMatchObject([
      { item: untouchedPath, ok: false },
    ])
    const sourceCheck = report.checks.find((check) => check.item === sourcePath)
    const destCheck = report.checks.find((check) => check.item === destPath)
    expect(sourceCheck?.ok).toBe(true)
    expect(sourceCheck?.note).toContain('gone from the tree')
    expect(destCheck?.ok).toBe(true)
    expect(destCheck?.note).toContain('exists')
  },
)

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when a claimed path exists on disk',
    'it should keep the existing note rather than widening into "anything claimed passes"',
  ].join(', '),
  () => {
    // given — a file that exists, and is NOT in the observed set at all
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-diff-claims-exists-'))
    writeFileSync(join(repoRoot, 'kept.txt'), 'content\n')

    const run = runWithRepoRoot(repoRoot)
    const envelope = envelopeClaiming(['kept.txt'])

    // when — the observed set is empty; only existence can satisfy this
    const report = diffMatchesClaims.check(envelope, run, [])

    // then
    expect(violationsOf(report)).toHaveLength(0)
    expect(report.checks[0]?.note).toContain('exists')
    expect(report.checks[0]?.note).not.toContain('observed as changed')
  },
)

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when a claim and an observed path name the same file through different spellings (relative vs. absolute)',
    'it should resolve both and treat them as one path, not two strings',
  ].join(', '),
  () => {
    // given
    /*
     * A deleted file the agent claimed by its workspace-relative
     * spelling, and an observed path for the same file given as the
     * resolved absolute path (the spelling `changedPaths` may carry). Both
     * must resolve through the same root resolution to be
     * recognised as one path rather than two unrelated strings.
     */
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-claims-roots-'))

    const run = runWithRepoRoot(repoRoot)
    const claim = 'nested/sub/removed.txt'
    const envelope = envelopeClaiming([claim])
    const absoluteObserved = join(repoRoot, claim)

    // when — the file does not exist, but the observed path (given as an
    // absolute path) names the same file the claim resolves to
    const report = diffMatchesClaims.check(envelope, run, [absoluteObserved])

    // then — settled as satisfied by observation, same path either way
    expect(violationsOf(report)).toHaveLength(0)
    expect(report.checks[0]?.ok).toBe(true)
    expect(report.checks[0]?.note).toContain('gone from the tree')
  },
)

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when a relative claim exists under neither run.repoRoot nor process.cwd(), nor the observed set',
    'it should still fail, reporting the claimed spelling',
  ].join(', '),
  () => {
    // given — a repo root that does NOT contain the claimed file, and a run
    // that did not observe it changed either
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-diff-claims-wrong-'))
    const claimedPath = 'out/does-not-exist.txt'

    const run = runWithRepoRoot(repoRoot)
    const envelope = envelopeClaiming([claimedPath])

    // when
    const report = diffMatchesClaims.check(envelope, run, [])

    // then — exactly one violation, naming the claimed spelling
    const violations = violationsOf(report)
    expect(violations).toHaveLength(1)
    expect(report.checks).toHaveLength(1)
    expect(report.checks[0]?.item).toBe(claimedPath)
    expect(report.checks[0]?.ok).toBe(false)
  },
)

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when the claim is an absolute path outside run.repoRoot',
    'it should honour the absolute path as written',
  ].join(', '),
  () => {
    // given — a file OUTSIDE repoRoot, claimed by its absolute path
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-diff-claims-root-'))
    const outside = mkdtempSync(join(tmpdir(), 'crust-diff-claims-outside-'))
    const absolutePath = join(outside, 'elsewhere.txt')
    writeFileSync(absolutePath, 'content\n')

    const run = runWithRepoRoot(repoRoot)
    const envelope = envelopeClaiming([absolutePath])

    // when
    const report = diffMatchesClaims.check(envelope, run, [absolutePath])

    // then
    expect(violationsOf(report)).toHaveLength(0)
  },
)

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when run.repoRoot is absent',
    'it should fall back to resolving the claim against process.cwd()',
  ].join(', '),
  () => {
    // given — a TRun with no repoRoot, and a file under a chdir'd cwd
    const cwdDir = mkdtempSync(join(tmpdir(), 'crust-diff-claims-fallback-'))
    writeFileSync(join(cwdDir, 'fallback.txt'), 'content\n')

    const was = process.cwd()
    process.chdir(cwdDir)

    try {
      const run = runWithoutRepoRoot()
      const envelope = envelopeClaiming(['fallback.txt'])

      // when
      const report = diffMatchesClaims.check(envelope, run, ['fallback.txt'])

      // then — no throw, and the relative claim resolves against cwd
      expect(violationsOf(report)).toHaveLength(0)
    } finally {
      process.chdir(was)
    }
  },
)

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when the workspace is nested inside the VCS root and the claim lives above the workspace',
    'it should resolve against the VCS root, naming it in the check, and warn without failing the gate',
  ].join(', '),
  () => {
    // given
    /*
     * A VCS root containing the claimed file, and a workspace one level below the VCS root.
     */
    const vcsRootDir = mkdtempSync(join(tmpdir(), 'crust-claims-nested-vcs-'))
    mkdirSync(join(vcsRootDir, '.prodcontainer', 'spotify-gateway'), {
      recursive: true,
    })
    writeFileSync(
      join(vcsRootDir, '.prodcontainer', 'spotify-gateway', 'Dockerfile'),
      'FROM scratch\n',
    )
    const workspaceDir = join(vcsRootDir, '_newstack')
    mkdirSync(workspaceDir, { recursive: true })

    const { run, events } = traced()
    const nested = {
      ...run,
      repoRoot: workspaceDir,
      vcsRoot: vcsRootDir,
    } as unknown as TRun
    const claim = '.prodcontainer/spotify-gateway/Dockerfile'
    const envelope = envelopeClaiming([claim])

    // when
    const report = diffMatchesClaims.check(envelope, nested, [claim])

    // then — resolved, not failed
    expect(violationsOf(report)).toHaveLength(0)
    expect(report.checks[0]?.note).toContain('(vcs)')
    // and — a warning was raised naming the path, never a gate failure
    const warning = events.find((event) => event.name === 'tree_warning')
    expect(warning?.payload).toMatchObject({
      kind: 'outside_workspace',
      paths: [claim],
    })
  },
)

test(
  [
    'given use-cases/gates::diffMatchesClaims',
    'when the workspace equals the VCS root and the claim resolves inside it',
    'it should name the workspace in the check and raise no warning',
  ].join(', '),
  () => {
    // given — the ordinary, unnested case
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-claims-flat-'))
    writeFileSync(join(repoRoot, 'README.md'), 'hi\n')

    const { run, events } = traced()
    const flat = { ...run, repoRoot, vcsRoot: repoRoot } as unknown as TRun
    const envelope = envelopeClaiming(['README.md'])

    // when
    const report = diffMatchesClaims.check(envelope, flat, ['README.md'])

    // then
    expect(violationsOf(report)).toHaveLength(0)
    expect(report.checks[0]?.note).toContain('(workspace)')
    expect(
      events.find((event) => event.name === 'tree_warning'),
    ).toBeUndefined()
  },
)
