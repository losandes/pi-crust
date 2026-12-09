import { expect, mock, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import {
  citations,
  findingsFor,
  gitProbe,
  liveDeps,
  main,
  repositoryRoot,
  type TCheckPromptDeps,
  type TPathProbe,
} from './check-prompt-citations'

const committed: TPathProbe = {
  ignored: () => false,
  exists: () => true,
  tracked: () => true,
  isFile: () => true,
  lineCount: () => 10,
  dirty: () => false,
}

const captured = (overrides: Partial<TCheckPromptDeps>) => {
  const out = mock((_line: string) => undefined)
  const err = mock((_line: string) => undefined)
  const deps: TCheckPromptDeps = {
    probe: committed,
    fileExists: () => true,
    read: () => '',
    readStdin: () => '',
    out,
    err,
    ...overrides,
  }
  return {
    deps,
    out: () => out.mock.calls.map(([line]) => line),
    err: () => err.mock.calls.map(([line]) => line),
  }
}

const citationCases = [
  {
    name: 'a path with a line range',
    text: 'see `packages/crust/src/a.ts:3-7`',
    expected: [
      {
        token: 'packages/crust/src/a.ts:3-7',
        path: 'packages/crust/src/a.ts',
        line: 7,
      },
    ],
  },
  {
    name: 'a path with one line',
    text: 'see `SKILL.md:4`',
    expected: [{ token: 'SKILL.md:4', path: 'SKILL.md', line: 4 }],
  },
  {
    name: 'a directory',
    text: 'under `packages/crust/src/`',
    expected: [
      {
        token: 'packages/crust/src/',
        path: 'packages/crust/src/',
        line: undefined,
      },
    ],
  },
  {
    name: 'a ref, a placeholder and a bare word',
    text: '`origin/HEAD`, `specs/<name>.md` and `ship`',
    expected: [],
  },
]

for (const { name, text, expected } of citationCases) {
  test(
    [
      `given a prompt citing ${name}`,
      'when citations are extracted',
      'it should return only claims that a path exists',
    ].join(', '),
    () => {
      // given
      const prompt = text

      // when
      const actual = citations(prompt)

      // then
      expect(actual).toEqual(expected)
    },
  )
}

const findingCases = [
  {
    name: 'a gitignored path',
    probe: { ...committed, ignored: () => true },
    line: undefined,
    expected: ['violation:gitignored'],
  },
  {
    name: 'a missing path',
    probe: { ...committed, exists: () => false },
    line: undefined,
    expected: ['violation:missing'],
  },
  {
    name: 'an untracked path',
    probe: { ...committed, tracked: () => false },
    line: undefined,
    expected: ['violation:untracked'],
  },
  {
    name: 'a line past the end of a dirty file',
    probe: { ...committed, dirty: () => true },
    line: 11,
    expected: ['violation:line-out-of-range', 'warning:uncommitted-changes'],
  },
  {
    name: 'a line within a committed file',
    probe: committed,
    line: 10,
    expected: [],
  },
  {
    name: 'a line on a directory',
    probe: { ...committed, isFile: () => false, dirty: () => true },
    line: 99,
    expected: [],
  },
]

for (const { name, probe, line, expected } of findingCases) {
  test(
    [
      `given ${name}`,
      'when the citation is checked',
      'it should report the matching findings',
    ].join(', '),
    () => {
      // given
      const citation = { token: 'a/b.ts', path: 'a/b.ts', line }

      // when
      const actual = findingsFor(probe)(citation).map(
        (one) => `${one.severity}:${one.rule}`,
      )

      // then
      expect(actual).toEqual(expected)
    },
  )
}

test(
  [
    'given no arguments',
    'when the checker runs',
    'it should print usage and exit 2',
  ].join(', '),
  () => {
    // given
    const { deps, err } = captured({})

    // when
    const actual = main(deps)([])

    // then
    expect(actual).toBe(2)
    expect(err()[0]).toStartWith('usage:')
  },
)

test(
  [
    'given a prompt file that does not exist',
    'when the checker runs',
    'it should name the file and exit 2',
  ].join(', '),
  () => {
    // given
    const { deps, err } = captured({ fileExists: () => false })

    // when
    const actual = main(deps)(['nope.md'])

    // then
    expect(actual).toBe(2)
    expect(err()).toEqual(['error: no such file: nope.md'])
  },
)

test(
  [
    'given a prompt on stdin citing a missing path',
    'when the checker runs',
    'it should report the violation and exit 1',
  ].join(', '),
  () => {
    // given
    const { deps, out } = captured({
      probe: { ...committed, exists: () => false },
      readStdin: () => 'see `a/b.ts`',
    })

    // when
    const actual = main(deps)(['-'])

    // then
    expect(actual).toBe(1)
    expect(out().at(-1)).toBe(
      'check-prompt-citations: stdin citations=1 violations=1 warnings=0',
    )
  },
)

test(
  [
    'given a multi-paragraph prompt file citing a file with uncommitted changes',
    'when the checker runs',
    'it should warn about the file only and exit 0',
  ].join(', '),
  () => {
    // given
    const { deps, out } = captured({
      probe: { ...committed, dirty: () => true },
      read: () => 'see `a/b.ts`\n\nmore\n\nand more',
    })

    // when
    const actual = main(deps)(['prompt.md'])

    // then
    expect(actual).toBe(0)
    expect(out()).toEqual([
      '  prompt.md: `a/b.ts`',
      '      [warning: uncommitted-changes] line numbers may not match the revision a later reader sees',
      'check-prompt-citations: prompt.md citations=1 violations=0 warnings=1',
    ])
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a git repository with committed, dirty, untracked and ignored files',
    'when the git probe inspects each path',
    'it should report what git and the filesystem say',
  ].join(', '),
  () => {
    // given
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'crust-citations-')))
    using _cleanup = {
      [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
    }
    const git = (...args: readonly string[]): void => {
      spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: root })
    }
    git('init', '-q')
    writeFileSync(join(root, '.gitignore'), 'ignored.md\n')
    writeFileSync(join(root, 'committed.md'), 'a\nb\n')
    writeFileSync(join(root, 'dirty.md'), 'a\n')
    git('add', '.')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init')
    writeFileSync(join(root, 'dirty.md'), 'a\nchanged\n')
    writeFileSync(join(root, 'untracked.md'), 'a\n')
    writeFileSync(join(root, 'ignored.md'), 'a\n')
    const probe = gitProbe(repositoryRoot(root))

    // when
    const actual = {
      ignored: probe.ignored('ignored.md'),
      exists: probe.exists('missing.md'),
      tracked: probe.tracked('untracked.md'),
      isFile: probe.isFile('committed.md'),
      lines: probe.lineCount('committed.md'),
      dirty: [probe.dirty('dirty.md'), probe.dirty('committed.md')],
    }

    // then
    expect(actual).toEqual({
      ignored: true,
      exists: false,
      tracked: false,
      isFile: true,
      lines: 2,
      dirty: [true, false],
    })
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a prompt file in a git repository citing a tracked and an untracked file',
    'when the checker runs with its live adapters',
    'it should report the untracked file and exit 1',
  ].join(', '),
  () => {
    // given
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'crust-citations-')))
    using _cleanup = {
      [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
    }
    spawnSync('git', ['init', '-q'], { cwd: root })
    writeFileSync(join(root, 'tracked.md'), 'a\n')
    spawnSync('git', ['add', 'tracked.md'], { cwd: root })
    spawnSync(
      'git',
      [
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@t',
        'commit',
        '-qm',
        'init',
      ],
      { cwd: root },
    )
    writeFileSync(join(root, 'untracked.md'), 'a\n')
    const prompt = join(root, 'prompt.txt')
    writeFileSync(prompt, 'see `tracked.md` and `untracked.md`')
    const { deps, out } = captured({})

    // when
    const actual = main({ ...liveDeps(root), out: deps.out, err: deps.err })([
      prompt,
    ])

    // then
    expect(actual).toBe(1)
    expect(out().at(-1)).toBe(
      `check-prompt-citations: ${prompt} citations=2 violations=1 warnings=0`,
    )
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a directory outside any git repository',
    'when the repository root is resolved',
    'it should fall back to that directory',
  ].join(', '),
  () => {
    // given
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'crust-no-repo-')))
    using _cleanup = {
      [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }),
    }

    // when
    const actual = repositoryRoot(dir)

    // then
    expect(actual).toBe(dir)
  },
)
