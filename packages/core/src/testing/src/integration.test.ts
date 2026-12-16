import { expect, test } from 'bun:test'
import { SKIP_INTEGRATION } from './integration'

test(
  [
    'given the integration opt-in environment variable',
    'when reading the integration switch',
    'it should skip integration tests unless the value is exactly true',
  ].join(', '),
  () => {
    // given
    const optIn = process.env.RUN_INTEGRATION_TESTS

    // when
    const actual = SKIP_INTEGRATION

    // then
    expect(actual).toBe(optIn !== 'true')
  },
)
