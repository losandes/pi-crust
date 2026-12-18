import { expect, test } from 'bun:test'
import { fail, succeed } from '@polyn/pi-crust-core/typedefs'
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

for (const value of [
  'crust-458c6e45-identify-fb55',
  'crust-c739bd19-code-review-c598',
  'crust-custom.run_1-build-abcd',
  'crust-458c6e45-identify-fb55.jsonl',
  'conversation.JSONL',
  '01A23C6D-bcf2-7025-8c39-47fd910e7a2a',
]) {
  test(
    [
      `given the conversation ${value}`,
      'when classifying the conversation',
      'it should preserve the written id or path at the session port',
    ].join(', '),
    () => {
      // given
      let calls: readonly unknown[] = []
      const classify = classifyImportSource({
        runExists: () => false,
        sessionFile: (name) => {
          calls = [...calls, name]
          return succeed('/resolved/conversation.jsonl')
        },
      })
      // when
      const actual = classify(value)
      // then
      expect(calls).toEqual([
        { form: /\.jsonl$/i.test(value) ? 'path' : 'id', value },
      ])
      expect(actual).toEqual(
        succeed({
          kind: 'pi-session',
          written: value,
          path: '/resolved/conversation.jsonl',
        }),
      )
    },
  )
}

for (const [value, expected] of [
  ['#212', 'github-issue'],
  ['https://github.com/owner/repo/issues/212#issuecomment-1', 'github-issue'],
  ['http://github.com/owner/repo/issues/212', 'github-issue'],
  ['notes/review.md', 'document'],
  ['a.MD', 'document'],
  ['deadbeef', 'run'],
  ['0000beef', 'no run has that id'],
  ['notes/review.txt', 'Accepted forms:'],
  ['crust-not-a-session', 'Accepted forms:'],
  ['owner/repo#1', 'Accepted forms:'],
  ['a.markdown', 'Accepted forms:'],
  ['https://example.invalid/review.md', 'Accepted forms:'],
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
