import { expect, test } from 'bun:test'
import { resolveText } from './resolve-text'

for (const { text, file, expected } of [
  { text: ' words here ', file: undefined, expected: 'words here' },
  { text: undefined, file: undefined, expected: '' },
  { text: undefined, file: 'answer.md', expected: 'from file' },
])
  test(
    [
      'given words or a file',
      `when resolving ${JSON.stringify({ text, file })}`,
      'it should return trimmed text',
    ].join(', '),
    () => {
      // given
      const resolve = resolveText({ read: () => ' from file\n' })
      // when
      const actual = resolve({ text, file })
      // then
      expect(actual).toEqual({ status: 'ok', data: expected })
    },
  )

test(
  [
    'given both words and a file',
    'when resolving text',
    'it should refuse without reading',
  ].join(', '),
  () => {
    // given
    const resolve = resolveText({
      read: () => {
        throw new Error('must not read')
      },
    })
    // when
    const actual = resolve({ text: '', file: 'answer.md' })
    // then
    expect(actual).toEqual({
      status: 'error',
      error: {
        kind: 'usage',
        messages: ['give the text as words or with --file, not both'],
      },
    })
  },
)

test(
  [
    'given an unreadable file',
    'when resolving text',
    'it should name the typed path and cause',
  ].join(', '),
  () => {
    // given
    const resolve = resolveText({
      read: () => {
        throw new Error('missing')
      },
    })
    // when
    const actual = resolve({ text: undefined, file: './missing.md' })
    // then
    expect(actual).toEqual({
      status: 'error',
      error: {
        kind: 'usage',
        messages: ['cannot read --file ./missing.md: missing'],
      },
    })
  },
)
