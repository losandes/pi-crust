import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crustConfigSchema } from '../../../../lib/contracts'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import { liveTaskPorts, runChangeTasks } from '../../../tasks'
import { snapshotTree } from '../../../workspace'

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a shell-sensitive file name discovered from Git',
    'when rendering tasks over the untracked and tracked edits',
    'it should pass the original file name verbatim as one shell argument',
  ].join(', '),
  async () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-task-discovery-'))
    const git = (...args: readonly string[]) =>
      execFileSync('git', args, { cwd: root })
    const path = "a b; echo pwned $HOME's.ts"
    const roots = { workspaceRoot: root, vcsRoot: root }
    const artifact = join(root, '.git/task.log')
    const cfg = crustConfigSchema.parse({
      tasks: {
        check: {
          when: [{ on: 'change' }],
          run: 'set -- {{changed_paths}}; printf \'%s\\n\' "$#" "$1"',
        },
      },
    })
    const execute = (paths: readonly string[]) =>
      runChangeTasks(liveTaskPorts)({
        cfg,
        root,
        baseRef: '',
        contributions: [{ instance: 'build', activity: 'build', paths }],
        artifactFor: () => artifact,
        onCommandStart: () => undefined,
        onCommandEnd: () => undefined,
      })
    const changed = (before: Readonly<Record<string, string>>) =>
      Object.entries(snapshotTree(roots))
        .filter(([name, stat]) => before[name] !== stat)
        .map(([name]) => name)
    try {
      git('init', '-q')
      git(
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'initial',
        '--allow-empty',
      )
      const before = snapshotTree(roots)
      // when
      writeFileSync(join(root, path), 'first\n')
      const untracked = await execute(changed(before))
      const untrackedLog = readFileSync(artifact, 'utf8')
      git('add', '--', path)
      git(
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'track path',
      )
      writeFileSync(join(root, path), 'edited\n')
      const tracked = await execute(changed(before))
      const trackedLog = readFileSync(artifact, 'utf8')
      // then
      expect(untracked.results[0]?.passed).toBe(true)
      expect(tracked.results[0]?.passed).toBe(true)
      expect(untrackedLog).toContain(
        `--- stdout ---\n1\n${path}\n\n--- stderr ---`,
      )
      expect(trackedLog).toContain(
        `--- stdout ---\n1\n${path}\n\n--- stderr ---`,
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an existing untracked TypeScript file matching a change task',
    'when rewriting it and then adding another matching file',
    'it should select the task for each changed path',
  ].join(', '),
  async () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-task-discovery-'))
    try {
      execFileSync('git', ['init', '-q'], { cwd: root })
      mkdirSync(join(root, 'src'))
      writeFileSync(join(root, 'src/existing.ts'), 'one')
      const roots = { workspaceRoot: root, vcsRoot: root }
      const cfg = crustConfigSchema.parse({
        tasks: {
          lint: {
            when: [{ on: 'change' }],
            match: ['src/*.ts'],
            run: 'lint {{changed_paths}}',
          },
        },
      })
      const execute = (paths: readonly string[]) =>
        runChangeTasks({
          runShell: async () => ({
            returncode: 0,
            timedOut: false,
            stdout: '',
            stderr: '',
            durationSeconds: 0,
          }),
          writeArtifact: () => undefined,
          exists: existsSync,
        })({
          cfg,
          root,
          baseRef: '',
          contributions: [{ instance: 'build', activity: 'build', paths }],
          artifactFor: () => join(root, '.git/task.log'),
          onCommandStart: () => undefined,
          onCommandEnd: () => undefined,
        })
      const before = snapshotTree(roots)

      // when
      writeFileSync(join(root, 'src/existing.ts'), 'two')
      const rewritten = snapshotTree(roots)
      const rewrittenPaths = Object.entries(rewritten)
        .filter(([path, value]) => before[path] !== value)
        .map(([path]) => path)
      const rewriteOutcome = await execute(rewrittenPaths)
      writeFileSync(join(root, 'src/new.ts'), 'new')
      const added = snapshotTree(roots)
      const addedPaths = Object.entries(added)
        .filter(([path, value]) => rewritten[path] !== value)
        .map(([path]) => path)
      const additionOutcome = await execute(addedPaths)

      // then
      expect(rewrittenPaths).toEqual(['src/existing.ts'])
      expect(
        rewriteOutcome.results.flatMap((result) =>
          result.commands.map(({ command }) => command),
        ),
      ).toEqual(['lint src/existing.ts'])
      expect(addedPaths).toEqual(['src/new.ts'])
      expect(
        additionOutcome.results.flatMap((result) =>
          result.commands.map(({ command }) => command),
        ),
      ).toEqual(['lint src/new.ts'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an already-dirty tracked TypeScript file matching a change task',
    'when rewriting it without changing its line counts',
    'it should select the task for the rewritten path',
  ].join(', '),
  async () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-task-discovery-'))
    const git = (...args: readonly string[]) =>
      execFileSync('git', args, { cwd: root })
    try {
      git('init', '-q')
      mkdirSync(join(root, 'src'))
      writeFileSync(join(root, 'src/tracked.ts'), 'export const value = 1;\n')
      git('add', '-A')
      git(
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'initial',
      )
      const roots = { workspaceRoot: root, vcsRoot: root }
      const cfg = crustConfigSchema.parse({
        tasks: {
          lint: {
            when: [{ on: 'change' }],
            match: ['src/*.ts'],
            run: 'lint {{changed_paths}}',
          },
        },
      })
      const execute = (paths: readonly string[]) =>
        runChangeTasks({
          runShell: async () => ({
            returncode: 0,
            timedOut: false,
            stdout: '',
            stderr: '',
            durationSeconds: 0,
          }),
          writeArtifact: () => undefined,
          exists: existsSync,
        })({
          cfg,
          root,
          baseRef: '',
          contributions: [{ instance: 'build', activity: 'build', paths }],
          artifactFor: () => join(root, '.git/task.log'),
          onCommandStart: () => undefined,
          onCommandEnd: () => undefined,
        })
      writeFileSync(join(root, 'src/tracked.ts'), 'export const value = 2;\n')
      const before = snapshotTree(roots)

      // when
      writeFileSync(join(root, 'src/tracked.ts'), 'export const value = 999;\n')
      const rewritten = snapshotTree(roots)
      const rewrittenPaths = Object.entries(rewritten)
        .filter(([path, value]) => before[path] !== value)
        .map(([path]) => path)
      const outcome = await execute(rewrittenPaths)

      // then
      expect(rewrittenPaths).toEqual(['src/tracked.ts'])
      expect(
        outcome.results.flatMap((result) =>
          result.commands.map(({ command }) => command),
        ),
      ).toEqual(['lint src/tracked.ts'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
