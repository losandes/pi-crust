import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { recordedInvocation, sessionDirOf } from './recorded-invocation'

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), 'recorded-invocation-'))
  return {
    root,
    [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
  }
}
for (const text of [
  '',
  'not JSON',
  '{}',
  'null',
  '{"argv":["bun","/x/runtime/commands/run.ts"],"cwd":"/repo"}',
  '{"command":"run","argv":[1],"cwd":"/repo"}',
  '{"command":"","argv":[],"cwd":"/repo"}',
])
  test(
    [
      `given an incompatible invocation ${JSON.stringify(text)}`,
      'when read',
      'it should refuse it without changing the file',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      const path = join(f.root, 'invocation.json')
      writeFileSync(path, text)
      // when
      const actual = recordedInvocation(f.root)
      // then
      expect(actual).toEqual({ kind: 'earlier-version' })
      expect(readFileSync(path, 'utf8')).toBe(text)
    },
  )
test(
  [
    'given a current invocation',
    'when read',
    'it should retain its command argv and working directory',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    const invocation = {
      command: 'gh-issue',
      argv: ['two word prompt', '--approve-after', 'plan'],
      cwd: '/repo',
    }
    writeFileSync(join(f.root, 'invocation.json'), JSON.stringify(invocation))
    // when
    const actual = recordedInvocation(f.root)
    // then
    expect(actual).toEqual({ kind: 'recorded', invocation })
    expect(sessionDirOf(join(f.root, 'crust.db'), 'abc')).toBe(
      join(f.root, 'sessions', 'abc'),
    )
  },
)
test(
  ['given no recorded invocation', 'when read', 'it should return absent'].join(
    ', ',
  ),
  () => {
    // given
    using f = fixture()
    // when
    const actual = recordedInvocation(f.root)
    // then
    expect(actual).toEqual({ kind: 'absent' })
  },
)
