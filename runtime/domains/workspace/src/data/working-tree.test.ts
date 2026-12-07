import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { safeParseSettlement } from '../../../../../lib/typedefs'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import { historyPaths, snapshotTree } from './working-tree'

const NAMES = [
  'src/ascii.ts',
  'src/café.ts',
  'src/ leading space.ts',
  'src/trailing space.ts ',
  'src/tab\tname.ts',
  'src/line\nbreak.ts',
] as const

test.skipIf(SKIP_INTEGRATION)(
  [
    'given untracked filenames that Git quotes or whitespace trimming alters',
    'when snapshotting the working tree',
    'it should preserve every filename verbatim',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      mkdirSync(join(dir, 'src'))
      for (const name of NAMES) writeFileSync(join(dir, name), 'a\n')

      // when
      const actual = snapshotTree({ workspaceRoot: dir, vcsRoot: dir })

      // then
      expect(actual).toEqual(
        Object.fromEntries(
          NAMES.map((name) => [
            name,
            `untracked:${createHash('sha256').update('a\n').digest('hex')}`,
          ]),
        ),
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given edited tracked filenames that Git quotes or whitespace trimming alters',
    'when snapshotting the working tree',
    'it should preserve every filename with its numstat counts and content digest',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      mkdirSync(join(dir, 'src'))
      for (const name of NAMES) writeFileSync(join(dir, name), 'a\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'add filenames')
      for (const name of NAMES) writeFileSync(join(dir, name), 'b\n')

      // when
      const actual = snapshotTree({ workspaceRoot: dir, vcsRoot: dir })

      // then
      expect(actual).toEqual(
        Object.fromEntries(
          NAMES.map((name) => [
            name,
            `1,1:${createHash('sha256').update('b\n').digest('hex')}`,
          ]),
        ),
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a staged rename of a tracked three-line file',
    'when snapshotting the working tree',
    'it should fingerprint the old and new filenames separately',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      mkdirSync(join(dir, 'src'))
      writeFileSync(join(dir, 'src/old.ts'), '1\n2\n3\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'add old file')
      git(dir, 'mv', 'src/old.ts', 'src/renamed.ts')

      // when
      const actual = snapshotTree({ workspaceRoot: dir, vcsRoot: dir })

      // then
      expect(actual).toEqual({
        'src/old.ts': '0,3',
        'src/renamed.ts': `3,0:${createHash('sha256').update('1\n2\n3\n').digest('hex')}`,
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an already-dirty tracked text file',
    'when rewriting it without changing its line counts',
    'it should fingerprint each version by its counts and bytes',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const roots = { workspaceRoot: dir, vcsRoot: dir }
      writeFileSync(join(dir, 'README.md'), 'second\n')
      const before = snapshotTree(roots)

      // when
      writeFileSync(join(dir, 'README.md'), 'third\n')
      const after = snapshotTree(roots)

      // then
      expect(before['README.md']).toBe(
        `1,1:${createHash('sha256').update('second\n').digest('hex')}`,
      )
      expect(after['README.md']).toBe(
        `1,1:${createHash('sha256').update('third\n').digest('hex')}`,
      )
      expect(after['README.md']).not.toBe(before['README.md'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an already-dirty tracked binary file',
    'when rewriting its bytes',
    'it should retain binary counts and fingerprint each version by its bytes',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const roots = { workspaceRoot: dir, vcsRoot: dir }
      const path = join(dir, 'blob.bin')
      writeFileSync(path, Buffer.from([0, 1, 2, 3]))
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'add binary file')
      const first = Buffer.from([0, 9, 9, 9])
      const second = Buffer.from([0, 7, 7, 7, 7, 7])
      writeFileSync(path, first)
      const before = snapshotTree(roots)

      // when
      writeFileSync(path, second)
      const after = snapshotTree(roots)

      // then
      expect(before['blob.bin']).toBe(
        `-,-:${createHash('sha256').update(first).digest('hex')}`,
      )
      expect(after['blob.bin']).toBe(
        `-,-:${createHash('sha256').update(second).digest('hex')}`,
      )
      expect(after['blob.bin']).not.toBe(before['blob.bin'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a dirty tracked file',
    'when snapshotting twice without changing its bytes',
    'it should return equal snapshots',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const roots = { workspaceRoot: dir, vcsRoot: dir }
      writeFileSync(join(dir, 'README.md'), 'second\n')

      // when
      const before = snapshotTree(roots)
      const after = snapshotTree(roots)

      // then
      expect(after).toEqual(before)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a dirty tracked file in the first snapshot',
    'when restoring its HEAD content before the second snapshot',
    'it should omit the restored path from the second snapshot',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const roots = { workspaceRoot: dir, vcsRoot: dir }
      writeFileSync(join(dir, 'README.md'), 'second\n')
      const before = snapshotTree(roots)

      // when
      writeFileSync(join(dir, 'README.md'), 'before\n')
      const after = snapshotTree(roots)

      // then
      expect(Object.keys(before)).toContain('README.md')
      expect(Object.keys(after)).not.toContain('README.md')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a nested workspace with dirty tracked files inside and above it',
    'when snapshotting the working tree',
    'it should read both files from the VCS root and normalize their names',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const workspaceRoot = join(dir, 'workspace')
      mkdirSync(workspaceRoot)
      writeFileSync(join(workspaceRoot, 'inside.ts'), 'a\n')
      writeFileSync(join(dir, 'above.ts'), 'a\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'add nested files')
      writeFileSync(join(workspaceRoot, 'inside.ts'), 'b\n')
      writeFileSync(join(dir, 'above.ts'), 'b\n')

      // when
      const actual = snapshotTree({ workspaceRoot, vcsRoot: dir })

      // then
      const fingerprint = `1,1:${createHash('sha256').update('b\n').digest('hex')}`
      expect(actual).toEqual({
        'inside.ts': fingerprint,
        [join(dir, 'above.ts')]: fingerprint,
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given committed filenames that Git quotes or whitespace trimming alters',
    'when comparing the commits',
    'it should return every filename verbatim',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const from = git(dir, 'rev-parse', 'HEAD')
      mkdirSync(join(dir, 'src'))
      for (const name of NAMES) writeFileSync(join(dir, name), 'a\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'add filenames')

      // when
      const actual = historyPaths({ workspaceRoot: dir, vcsRoot: dir })(
        from,
        git(dir, 'rev-parse', 'HEAD'),
      )

      // then
      expect(actual.toSorted()).toEqual(NAMES.toSorted())
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given data/working-tree::historyPaths with modified, deleted, new and renamed paths',
    'when comparing two commits',
    'it should include both names of a rename (W1)',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      mkdirSync(join(dir, 'src'))
      for (const name of ['app', 'gone', 'old']) {
        writeFileSync(join(dir, `src/${name}.ts`), `${name}\n`)
      }
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'A')
      const from = git(dir, 'rev-parse', 'HEAD')
      writeFileSync(join(dir, 'src/app.ts'), 'changed\n')
      rmSync(join(dir, 'src/gone.ts'))
      writeFileSync(join(dir, 'src/new.ts'), 'new\n')
      renameSync(join(dir, 'src/old.ts'), join(dir, 'src/renamed.ts'))
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'B')

      // when
      const actual = historyPaths({ workspaceRoot: dir, vcsRoot: dir })(
        from,
        git(dir, 'rev-parse', 'HEAD'),
      )

      // then
      expect(actual.toSorted()).toEqual([
        'src/app.ts',
        'src/gone.ts',
        'src/new.ts',
        'src/old.ts',
        'src/renamed.ts',
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given data/working-tree::historyPaths with a nested workspace',
    'when history changes paths inside and above it',
    'it should normalize paths like snapshotTree (W2)',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      mkdirSync(join(dir, '_newstack'))
      writeFileSync(join(dir, '_newstack/inside.ts'), 'inside\n')
      writeFileSync(join(dir, 'above.ts'), 'above\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'A')
      const from = git(dir, 'rev-parse', 'HEAD')
      writeFileSync(join(dir, '_newstack/inside.ts'), 'changed inside\n')
      writeFileSync(join(dir, 'above.ts'), 'changed above\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'B')

      // when
      const actual = historyPaths({
        workspaceRoot: join(dir, '_newstack'),
        vcsRoot: dir,
      })(from, git(dir, 'rev-parse', 'HEAD'))

      // then
      expect(actual.toSorted()).toEqual(
        ['inside.ts', join(dir, 'above.ts')].toSorted(),
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

for (const [from, to] of [
  ['', 'b'],
  ['a', ''],
  ['a', 'a'],
] as const) {
  test(
    [
      `given data/working-tree::historyPaths with revisions ${JSON.stringify([from, to])}`,
      'when no history comparison is needed',
      'it should return no paths even with nonexistent roots (W3)',
    ].join(', '),
    () => {
      // given
      const roots = {
        workspaceRoot: '/nonexistent/crust-history',
        vcsRoot: '/nonexistent/crust-history',
      }

      // when
      const actual = historyPaths(roots)(from, to)

      // then
      expect(actual).toEqual([])
    },
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given data/working-tree::historyPaths with an unresolvable revision',
    'when git cannot compare the commits',
    'it should return no paths without throwing (W4)',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const from = git(dir, 'rev-parse', 'HEAD')

      // when
      const actual = historyPaths({ workspaceRoot: dir, vcsRoot: dir })(
        from,
        '0'.repeat(40),
      )

      // then
      expect(actual).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an already snapshotted untracked file holding one',
    'when rewriting it to two and snapshotting again',
    'it should fingerprint each version by its bytes',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const roots = { workspaceRoot: dir, vcsRoot: dir }
      const path = join(dir, 'existing.txt')
      writeFileSync(path, 'one')
      const before = snapshotTree(roots)

      // when
      writeFileSync(path, 'two')
      const after = snapshotTree(roots)

      // then
      expect(before['existing.txt']).toBe(
        `untracked:${createHash('sha256').update('one').digest('hex')}`,
      )
      expect(after['existing.txt']).toBe(
        `untracked:${createHash('sha256').update('two').digest('hex')}`,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an untracked file',
    'when snapshotting twice without changing its bytes',
    'it should return equal snapshots',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      writeFileSync(join(dir, 'existing.txt'), 'one')
      const roots = { workspaceRoot: dir, vcsRoot: dir }

      // when
      const before = snapshotTree(roots)
      const after = snapshotTree(roots)

      // then
      expect(after).toEqual(before)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an untracked dangling symbolic link',
    'when snapshotting the working tree',
    'it should retain the untracked fallback without throwing',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      symlinkSync('missing', join(dir, 'dangling'))

      // when
      const actual = snapshotTree({ workspaceRoot: dir, vcsRoot: dir })

      // then
      expect(actual.dangling).toBe('untracked')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a nested workspace with untracked files inside and above it',
    'when snapshotting the working tree',
    'it should read both files from the VCS root and normalize their names',
  ].join(', '),
  () => {
    // given
    const dir = aRepo()
    try {
      const workspaceRoot = join(dir, 'workspace')
      mkdirSync(workspaceRoot)
      writeFileSync(join(workspaceRoot, 'inside.txt'), 'inside')
      writeFileSync(join(dir, 'above.txt'), 'above')

      // when
      const actual = snapshotTree({ workspaceRoot, vcsRoot: dir })

      // then
      expect(actual).toEqual({
        'inside.txt': `untracked:${createHash('sha256').update('inside').digest('hex')}`,
        [join(dir, 'above.txt')]:
          `untracked:${createHash('sha256').update('above').digest('hex')}`,
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

const git = (cwd: string, ...args: readonly string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

/** A repository with one commit, so `diff HEAD` has something to be against. */
const aRepo = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-snapshot-'))
  const initialized = safeParseSettlement(() => {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 'tester@example.com')
    git(dir, 'config', 'user.name', 'tester')
    git(dir, 'config', 'commit.gpgsign', 'false')
    git(dir, 'config', 'core.quotePath', 'true')
    writeFileSync(join(dir, 'README.md'), 'before\n')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'first')

    return dir
  })
  if (initialized.status === 'error') {
    rmSync(dir, { recursive: true, force: true })
    throw initialized.error
  }
  return initialized.data
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given data/working-tree::snapshotTree',
    'when the workspace equals the VCS root',
    'it should fingerprint tracked and untracked paths by their ordinary relative spelling, unchanged from before this normalisation',
  ].join(', '),
  () => {
    // given — the ordinary, unnested case
    const dir = aRepo()
    try {
      writeFileSync(join(dir, 'README.md'), 'after\n')
      writeFileSync(join(dir, 'new.txt'), 'new\n')

      // when
      const actual = snapshotTree({ workspaceRoot: dir, vcsRoot: dir })

      // then
      expect(Object.keys(actual).toSorted()).toEqual(['README.md', 'new.txt'])
      expect(actual['new.txt']).toEqual(
        `untracked:${createHash('sha256').update('new\n').digest('hex')}`,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given data/working-tree::snapshotTree',
    'when the workspace is nested one level inside the VCS root',
    'it should report a path INSIDE the workspace relative to the workspace, and a path ABOVE it as absolute',
  ].join(', '),
  () => {
    // given
    /*
     * Given — `git diff HEAD --numstat` and `git ls-files --others
     * --exclude-standard` both print paths relative to the VCS root
     * regardless of cwd (1.2.1). A workspace one level below it must not
     * have those strings misread as workspace-relative — the defect this
     * spec exists to close.
     */
    const vcsRootDir = aRepo()
    try {
      const workspaceDir = join(vcsRootDir, '_newstack')
      mkdirSync(workspaceDir, { recursive: true })
      writeFileSync(
        join(workspaceDir, 'inside.txt'),
        'written inside the workspace\n',
      )
      mkdirSync(join(vcsRootDir, '.prodcontainer'), { recursive: true })
      writeFileSync(
        join(vcsRootDir, '.prodcontainer', 'Dockerfile'),
        'FROM scratch\n',
      )

      // when
      const actual = snapshotTree({
        workspaceRoot: workspaceDir,
        vcsRoot: vcsRootDir,
      })

      // then — workspace-relative inside, absolute above it
      expect(Object.keys(actual).toSorted()).toEqual(
        [
          'inside.txt',
          join(vcsRootDir, '.prodcontainer', 'Dockerfile'),
        ].toSorted(),
      )
    } finally {
      rmSync(vcsRootDir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given data/working-tree::snapshotTree',
    'when the directory is not a git repository at all',
    'it should return an empty snapshot rather than throw, covering 1.1.2/1.6.4',
  ].join(', '),
  () => {
    // given — a tree with no `.git` anywhere above it
    const dir = mkdtempSync(join(tmpdir(), 'crust-snapshot-no-git-'))
    try {
      writeFileSync(join(dir, 'untracked.txt'), 'nobody is watching\n')

      // when — both roots equal, the fallback `vcsRoot()` gives a tree like this
      const actual = snapshotTree({ workspaceRoot: dir, vcsRoot: dir })

      // then
      expect(actual).toEqual({})
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
