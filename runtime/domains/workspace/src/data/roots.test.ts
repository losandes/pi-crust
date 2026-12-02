import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  fromGit,
  normaliseFromGit,
  relativeToWorkspace,
  resolveClaim,
} from './roots'

const workspaceCases = [
  { input: '/repo/..private/secret.txt', expected: '..private/secret.txt' },
  { input: '/repo/..private', expected: '..private' },
  { input: '/repo/src/server.ts', expected: 'src/server.ts' },
  { input: '/outside/secret.txt', expected: '/outside/secret.txt' },
  { input: '/', expected: '/' },
  { input: '/repo', expected: '/repo' },
]

for (const { input, expected } of workspaceCases) {
  test(
    [
      'given data/roots::relativeToWorkspace',
      `when normalising ${input}`,
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      const workspaceRoot = '/repo'

      // when
      const actual = relativeToWorkspace(workspaceRoot, input)

      // then
      expect(actual).toEqual(expected)
    },
  )
}

const single = { workspaceRoot: '/repo', vcsRoot: '/repo' }
const mono = { workspaceRoot: '/repo/packages/app', vcsRoot: '/repo' }
const gitCases = [
  {
    roots: single,
    printed: '..private/secret.txt',
    expected: '..private/secret.txt',
  },
  {
    roots: mono,
    printed: 'packages/app/..private/secret.txt',
    expected: '..private/secret.txt',
  },
  {
    roots: mono,
    printed: 'packages/other/a.ts',
    expected: '/repo/packages/other/a.ts',
  },
  {
    roots: mono,
    printed: '..private/secret.txt',
    expected: '/repo/..private/secret.txt',
  },
]

for (const { roots, printed, expected } of gitCases) {
  test(
    [
      'given data/roots::normaliseFromGit',
      `when normalising ${printed} for ${roots.workspaceRoot}`,
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      const given = roots

      // when
      const actual = normaliseFromGit(given, printed)

      // then
      expect(actual).toEqual(expected)
    },
  )
}

const fromGitCases = [
  { printed: 'packages/app/a.ts', expected: '/repo/packages/app/a.ts' },
]

for (const { printed, expected } of fromGitCases) {
  test(
    [
      'given data/roots::fromGit',
      `when resolving ${printed} from the VCS root`,
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      const roots = mono

      // when
      const actual = fromGit(roots, printed)

      // then
      expect(actual).toEqual(expected)
    },
  )
}

const claimCases = [
  { claim: 'vcs-only.md', absolute: true, root: 'vcs' },
  { claim: 'missing.md', absolute: true, root: undefined },
  { claim: 'in-workspace.md', absolute: false, root: 'workspace' },
  { claim: 'vcs-only.md', absolute: false, root: 'vcs' },
  { claim: 'missing.md', absolute: false, root: undefined },
] as const

for (const { claim, absolute, root } of claimCases) {
  test(
    [
      'given data/roots::resolveClaim',
      `when resolving ${absolute ? 'absolute' : 'relative'} ${claim}`,
      `it should ${root ? `find the ${root} file` : 'return undefined'}`,
    ].join(', '),
    () => {
      // given
      const dir = mkdtempSync(join(tmpdir(), 'crust-roots-'))
      const roots = { workspaceRoot: join(dir, 'packages/app'), vcsRoot: dir }
      mkdirSync(roots.workspaceRoot, { recursive: true })
      writeFileSync(join(dir, 'vcs-only.md'), 'repository file')
      writeFileSync(
        join(roots.workspaceRoot, 'in-workspace.md'),
        'workspace file',
      )
      const input = absolute ? join(dir, claim) : claim
      const expected = root
        ? {
            path: join(root === 'workspace' ? roots.workspaceRoot : dir, claim),
            root,
          }
        : undefined

      // when
      const actual = resolveClaim(roots, input)
      rmSync(dir, { recursive: true, force: true })

      // then
      expect(actual).toEqual(expected)
    },
  )
}
