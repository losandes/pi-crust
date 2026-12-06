import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TEnvelopeBase, TRun } from '../../../../lib/contracts'
import { violationsOf } from '../../../../lib/contracts'
import {
  artifactsExist,
  filesNonEmpty,
  jsonParses,
} from './envelope-base-gates'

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

const envelopeWithArtifacts = (artifacts: readonly string[]): TEnvelopeBase =>
  ({
    status: 'success',
    summary: 'built it',
    artifacts,
    notes_for_next_agent: '',
    changed_files: [],
  }) as unknown as TEnvelopeBase

test(
  [
    'given an artifact that exists only at the VCS root',
    'when checking its existence from a nested workspace',
    'it should record the VCS note and warn without failing',
  ].join(', '),
  () => {
    // given
    const vcsRoot = mkdtempSync(join(tmpdir(), 'crust-artifact-vcs-'))
    const repoRoot = join(vcsRoot, 'workspace')
    mkdirSync(repoRoot)
    writeFileSync(join(vcsRoot, 'result.txt'), 'done\n')
    const { run, events } = traced()
    const nested = { ...run, repoRoot, vcsRoot } as TRun
    try {
      // when
      const actual = artifactsExist.check(
        envelopeWithArtifacts(['result.txt']),
        nested,
        [],
      )
      // then
      expect(violationsOf(actual)).toEqual([])
      expect(actual.checks[0]?.note).toContain('(vcs)')
      expect(
        events.find((event) => event.name === 'tree_warning')?.payload,
      ).toMatchObject({
        kind: 'outside_workspace',
        paths: ['result.txt'],
      })
    } finally {
      rmSync(vcsRoot, { recursive: true, force: true })
    }
  },
)

for (const { name, gate, path } of [
  { name: 'a directory', gate: filesNonEmpty, path: 'directory' },
  { name: 'a non-JSON artifact', gate: jsonParses, path: 'result.txt' },
]) {
  test(
    [
      `given ${name}`,
      `when checking ${gate.name}`,
      'it should record no check for an inapplicable artifact',
    ].join(', '),
    () => {
      // given
      const dir = mkdtempSync(join(tmpdir(), 'crust-artifact-skip-'))
      mkdirSync(join(dir, 'directory'))
      writeFileSync(join(dir, 'result.txt'), 'not JSON')
      try {
        // when
        const actual = gate.check(
          envelopeWithArtifacts([path]),
          runWithRepoRoot(dir),
          [],
        )
        // then
        expect(actual.checks).toEqual([])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given use-cases/gates::artifactsExist',
    'when the claimed artifact is relative to run.repoRoot but absent under process.cwd()',
    'it should resolve the claim against run.repoRoot',
  ].join(', '),
  () => {
    // given
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-artifacts-exist-'))
    mkdirSync(join(repoRoot, 'out'), { recursive: true })
    writeFileSync(join(repoRoot, 'out', 'result.txt'), 'done\n')

    const subdir = join(repoRoot, '_newstack')
    mkdirSync(subdir, { recursive: true })
    const was = process.cwd()
    process.chdir(subdir)

    try {
      const run = runWithRepoRoot(repoRoot)
      const envelope = envelopeWithArtifacts(['out/result.txt'])

      // when
      const report = artifactsExist.check(envelope, run, [])

      // then — the claim was actually checked, not silently skipped
      expect(report.checks).toHaveLength(1)
      expect(violationsOf(report)).toHaveLength(0)
    } finally {
      process.chdir(was)
    }
  },
)

test(
  [
    'given use-cases/gates::filesNonEmpty',
    'when the claimed artifact is relative to run.repoRoot but absent under process.cwd()',
    'it should resolve the claim against run.repoRoot',
  ].join(', '),
  () => {
    // given
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-files-non-empty-'))
    mkdirSync(join(repoRoot, 'out'), { recursive: true })
    writeFileSync(join(repoRoot, 'out', 'result.txt'), 'done\n')

    const subdir = join(repoRoot, '_newstack')
    mkdirSync(subdir, { recursive: true })
    const was = process.cwd()
    process.chdir(subdir)

    try {
      const run = runWithRepoRoot(repoRoot)
      const envelope = envelopeWithArtifacts(['out/result.txt'])

      // when
      const report = filesNonEmpty.check(envelope, run, [])

      // then — the claim was actually checked, not silently skipped
      // (filesNonEmpty skips any path that isn't `isFile`, so a report with
      // zero checks would mean the resolution against repoRoot never happened
      // rather than that it passed)
      expect(report.checks).toHaveLength(1)
      expect(violationsOf(report)).toHaveLength(0)
    } finally {
      process.chdir(was)
    }
  },
)

test(
  [
    'given use-cases/gates::jsonParses',
    'when the claimed artifact is relative to run.repoRoot but absent under process.cwd()',
    'it should resolve the claim against run.repoRoot',
  ].join(', '),
  () => {
    // given
    const repoRoot = mkdtempSync(join(tmpdir(), 'crust-json-parses-'))
    mkdirSync(join(repoRoot, 'out'), { recursive: true })
    writeFileSync(join(repoRoot, 'out', 'result.json'), '{"ok":true}')

    const subdir = join(repoRoot, '_newstack')
    mkdirSync(subdir, { recursive: true })
    const was = process.cwd()
    process.chdir(subdir)

    try {
      const run = runWithRepoRoot(repoRoot)
      const envelope = envelopeWithArtifacts(['out/result.json'])

      // when
      const report = jsonParses.check(envelope, run, [])

      // then — the claim was actually checked, not silently skipped
      // (jsonParses skips any path for which `fileExists` is false, so a
      // report with zero checks would mean the resolution against repoRoot
      // never happened rather than that it passed)
      expect(report.checks).toHaveLength(1)
      expect(violationsOf(report)).toHaveLength(0)
    } finally {
      process.chdir(was)
    }
  },
)
