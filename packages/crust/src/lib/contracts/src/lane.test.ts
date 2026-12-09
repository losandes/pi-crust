import { expect, test } from 'bun:test'
import { crustConfigSchema } from './config'
import { LANE_NAMES, laneFaults } from './lane'

for (const names of [[], ['engineer', 'code']]) {
  test(
    [
      `given #277 SC3 lane names ${JSON.stringify(names)}`,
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
    'given #277 SC3 an unknown reviewer lane',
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

test(
  [
    'given #277 SC3 the lane contract',
    'when parsing default configuration',
    'it should expose exactly the declared lane names',
  ].join(', '),
  () => {
    // given
    const document = {}
    // when
    const actual = crustConfigSchema.parse(document).lanes
    // then
    expect(Object.keys(actual)).toEqual([...LANE_NAMES])
  },
)
