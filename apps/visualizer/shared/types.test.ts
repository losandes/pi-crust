import { expect, test } from 'bun:test'
import { SESSION_STATUSES } from './types'

test(
  [
    'given the session status vocabulary',
    'when collected into a set',
    'it should name each status exactly once',
  ].join(', '),
  () => {
    // given
    const statuses = SESSION_STATUSES

    // when
    const unique = new Set(statuses)

    // then
    expect(unique.size).toBe(statuses.length)
  },
)
