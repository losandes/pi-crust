import { expect, test } from 'bun:test'
import { newId } from './ids'

for (const { name, length, expected } of [
  { name: 'the default length', length: undefined, expected: 8 },
  { name: 'an even length of 12', length: 12, expected: 12 },
  { name: 'an odd length of 7', length: 7, expected: 7 },
]) {
  test(
    [
      `given ${name}`,
      'when generating an identifier',
      'it should return exactly that many lowercase hexadecimal characters',
    ].join(', '),
    () => {
      // given
      const requested = length

      // when
      const actual = newId(requested)

      // then
      expect(actual).toHaveLength(expected)
      expect(actual).toMatch(/^[0-9a-f]+$/)
    },
  )
}
