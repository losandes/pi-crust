import { expect, test } from 'bun:test'
import { classifyImportSource } from './classify-import-source'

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
  ['conversation.jsonl', 'session import is not available yet'],
  [
    '01A23C6D-bcf2-7025-8c39-47fd910e7a2a',
    'session import is not available yet',
  ],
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
