import { expect, test } from 'bun:test'
import { themesUrl } from './fetch-registered-themes'

test(
  [
    'given the machine theme registrations',
    'when their address is asked for',
    'it should name the themes endpoint with no session scope',
  ].join(', '),
  () => {
    // given
    // when
    const actual = themesUrl()

    // then
    expect(actual).toBe('/api/themes')
  },
)
