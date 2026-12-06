import { expect, test } from 'bun:test'
import {
  currentColorsFrom,
  NO_COLORS,
  noColors,
  UNREADABLE_COLORS,
} from './current-colors'

for (const { name, body } of [
  { name: 'an array', body: [] },
  { name: 'a null response', body: JSON.parse('null') as unknown },
  { name: 'an events page', body: { events: [], cursor: 1, has_more: false } },
  {
    name: 'a non-string colour',
    body: { activities: { build: 1 }, lanes: {}, problem: '' },
  },
  { name: 'a missing problem', body: { activities: {}, lanes: {} } },
]) {
  test(
    [
      `given ${name}`,
      'when parsing current colours',
      'it should return empty maps and an unreadable problem',
    ].join(', '),
    () => {
      // given
      const input = body
      // when
      const actual = currentColorsFrom(input)
      // then
      expect(actual).toEqual(noColors(UNREADABLE_COLORS))
    },
  )
}

test(
  [
    'given a matching colours body',
    'when parsing current colours',
    'it should preserve the reported colours and problem',
  ].join(', '),
  () => {
    // given
    const body = {
      activities: { build: 'lime' },
      lanes: { code: 'green' },
      problem: '',
    }
    // when
    const actual = currentColorsFrom(body)
    // then
    expect(actual).toEqual(body)
  },
)

test(
  [
    'given the no-answer default',
    'when reading its maps and problem',
    'it should have empty maps and an empty problem',
  ].join(', '),
  () => {
    // given
    const expected = { activities: {}, lanes: {}, problem: '' }
    // when
    const actual = NO_COLORS
    // then
    expect(actual).toEqual(expected)
  },
)
