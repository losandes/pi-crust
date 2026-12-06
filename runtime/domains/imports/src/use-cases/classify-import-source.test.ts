import { expect, test } from 'bun:test'
import { fail, succeed } from '../../../../../lib/typedefs'
import { classifyImportSource } from './classify-import-source'

test(
  [
    'given an unresolvable conversation',
    'when classifying',
    'it should preserve the port failure',
  ].join(', '),
  () => {
    // given
    const error = new Error('missing session')
    const classify = classifyImportSource({
      runExists: () => false,
      sessionFile: () => fail(error),
    })
    // when
    const result = classify('missing.jsonl')
    // then
    expect(result).toEqual(fail(error))
  },
)

for (const [value, expected] of [
  ['#212', 'github-issue'],
  ['https://github.com/owner/repo/issues/212#issuecomment-1', 'github-issue'],
  ['http://github.com/owner/repo/issues/212', 'github-issue'],
  ['notes/review.md', 'document'],
  ['a.MD', 'document'],
  ['deadbeef', 'run'],
  ['0000beef', 'no run has that id'],
  ['notes/review.txt', 'Accepted forms:'],
  ['owner/repo#1', 'Accepted forms:'],
  ['a.markdown', 'Accepted forms:'],
  ['https://example.invalid/review.md', 'Accepted forms:'],
  ['conversation.jsonl', 'pi-session'],
  ['conversation.JSONL', 'pi-session'],
  ['01A23C6D-bcf2-7025-8c39-47fd910e7a2a', 'pi-session'],
] as const) {
  test(
    [
      'given an import source',
      `when classifying ${value}`,
      `it should report ${expected}`,
    ].join(', '),
    () => {
      // given
      const classify = classifyImportSource({
        runExists: (id) => id === 'deadbeef' || id === 'a.MD',
        sessionFile: (name) => succeed(`/sessions/${name.value}`),
      })
      // when
      const result = classify(value)
      // then
      if (result.status === 'ok')
        expect<string>(result.data.kind).toBe(expected)
      else {
        expect(result.error.message).toContain(value)
        expect(result.error.message).toContain(expected)
      }
    },
  )
}
