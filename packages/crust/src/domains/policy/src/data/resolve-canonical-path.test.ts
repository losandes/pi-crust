import { expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveCanonicalPath } from './resolve-canonical-path'

const cases = [
  { name: 'a final link', path: 'alias.txt', target: 'private/secret.txt' },
  {
    name: 'a linked parent',
    path: 'linkdir/secret.txt',
    target: 'private/secret.txt',
  },
  { name: 'two links', path: 'chain.txt', target: 'private/secret.txt' },
  {
    name: 'a missing child of a linked parent',
    path: 'linkdir/new/deep.txt',
    target: 'private/new/deep.txt',
  },
  {
    name: 'a dangling relative link',
    path: 'dangling.txt',
    target: 'private/new.txt',
  },
  {
    name: 'a dangling link chain',
    path: 'dangling-chain.txt',
    target: 'private/new.txt',
  },
  {
    name: 'a missing ordinary path',
    path: 'missing/new.txt',
    target: 'missing/new.txt',
  },
  { name: 'a cycle', path: 'a', target: 'a' },
  {
    name: 'an absolute dangling target',
    path: 'absolute-link.txt',
    target: 'private/new.txt',
  },
  {
    name: 'a link before parent traversal in a dangling target',
    path: 'parent-link.txt',
    target: 'actual/new.txt',
  },
  {
    name: 'a non-directory parent',
    path: 'private/secret.txt/child',
    target: 'private/secret.txt/child',
  },
  { name: 'an invalid path', path: 'invalid\0path', target: 'invalid\0path' },
]

for (const { name, path, target } of cases) {
  test(
    [
      `given ${name}`,
      'when resolving the canonical path',
      'it should follow links or preserve an unresolvable input',
    ].join(', '),
    () => {
      // given
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'crust-canonical-')))
      try {
        mkdirSync(join(root, 'private'))
        writeFileSync(join(root, 'private/secret.txt'), 'synthetic')
        symlinkSync('private/secret.txt', join(root, 'alias.txt'))
        symlinkSync('private', join(root, 'linkdir'))
        symlinkSync('alias.txt', join(root, 'chain.txt'))
        symlinkSync('private/new.txt', join(root, 'dangling.txt'))
        symlinkSync('dangling.txt', join(root, 'dangling-chain.txt'))
        symlinkSync('b', join(root, 'a'))
        symlinkSync('a', join(root, 'b'))
        symlinkSync(
          join(root, 'private/new.txt'),
          join(root, 'absolute-link.txt'),
        )
        mkdirSync(join(root, 'actual/deep'), { recursive: true })
        symlinkSync('actual/deep', join(root, 'detour'))
        symlinkSync('detour/../new.txt', join(root, 'parent-link.txt'))

        // when
        const actual = resolveCanonicalPath(join(root, path))

        // then
        expect(actual).toBe(join(root, target))
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
