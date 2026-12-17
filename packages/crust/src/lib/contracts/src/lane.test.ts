import { expect, test } from 'bun:test'
import { laneFaults } from './lane'

for (const names of [[], ['engineer', 'code']]) {
  test(
    [
      `given lane names ${JSON.stringify(names)}`,
      'when validating lanes',
      'it should accept the closed set without requiring configuration',
    ].join(', '),
    () => {
      // given
      const input = names
      // when
      const actual = laneFaults(input)
      // then
      expect(actual).toEqual([])
    },
  )
}

test(
  [
    'given an unknown reviewer lane',
    'when validating lanes',
    'it should name the rejected table and the permitted lanes',
  ].join(', '),
  () => {
    // given
    const names = ['reviewer']
    // when
    const actual = laneFaults(names)
    // then
    expect(actual).toHaveLength(1)
    expect(actual[0]).toBe(
      "'reviewer' is under [lanes.reviewer] and is not a lane — the lanes are engineer, code, and configuration cannot add one.",
    )
  },
)
