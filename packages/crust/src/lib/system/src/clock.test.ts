import { expect, test } from 'bun:test'
import { monotonicMs, nowIso } from './clock'

test(
  [
    'given the current instant',
    'when reading the timestamp',
    'it should return that instant in canonical UTC Z form',
  ].join(', '),
  () => {
    // given
    const before = Date.now()

    // when
    const actual = nowIso()
    const after = Date.now()

    // then
    expect(actual).toBe(new Date(actual).toISOString())
    expect(actual.endsWith('Z')).toBe(true)
    expect(Date.parse(actual)).toBeGreaterThanOrEqual(before)
    expect(Date.parse(actual)).toBeLessThanOrEqual(after)
  },
)

test(
  [
    'given a monotonic clock reading',
    'when reading the clock again',
    'it should not decrease',
  ].join(', '),
  () => {
    // given
    const before = monotonicMs()

    // when
    const actual = monotonicMs()

    // then
    expect(actual).toBeGreaterThanOrEqual(before)
  },
)
