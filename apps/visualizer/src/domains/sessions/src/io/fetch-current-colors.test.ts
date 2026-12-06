import { expect, mock, test } from 'bun:test'
import { noColors, UNREADABLE_COLORS } from '../typedefs/current-colors'
import { createFetchCurrentColors } from './fetch-current-colors'

test(
  [
    'given a workspace and run needing URL encoding',
    'when requesting current colours',
    'it should make one GET without headers or a write token',
  ].join(', '),
  async () => {
    // given
    const request = mock((..._args: Parameters<typeof fetch>) =>
      Promise.resolve(Response.json(noColors(''))),
    )
    // when
    await createFetchCurrentColors(request)('my tree', 'run/1')
    // then
    expect(request.mock.calls).toEqual([
      ['/api/workspaces/my%20tree/colors?run=run%2F1'],
    ])
  },
)

for (const { name, response, expected } of [
  {
    name: 'matching colours',
    response: Response.json({
      activities: { build: 'lime' },
      lanes: { code: 'green' },
      problem: '',
    }),
    expected: {
      activities: { build: 'lime' },
      lanes: { code: 'green' },
      problem: '',
    },
  },
  {
    name: 'an unavailable configuration',
    response: Response.json(noColors('invalid configuration')),
    expected: noColors('invalid configuration'),
  },
  {
    name: '404',
    response: new Response('', { status: 404 }),
    expected: noColors('current colours request answered 404'),
  },
  {
    name: '400',
    response: new Response('', { status: 400 }),
    expected: noColors('current colours request answered 400'),
  },
  {
    name: 'non-JSON',
    response: new Response('not JSON'),
    expected: noColors(UNREADABLE_COLORS),
  },
  {
    name: 'unrelated JSON',
    response: Response.json([]),
    expected: noColors(UNREADABLE_COLORS),
  },
]) {
  test(
    [
      `given a server answering ${name}`,
      'when requesting current colours',
      'it should resolve to the colours or a problem without rejecting',
    ].join(', '),
    async () => {
      // given
      const fetchColors = createFetchCurrentColors(async () => response)
      // when
      const actual = await fetchColors('main', 'run')
      // then
      expect(actual).toEqual(expected)
    },
  )
}

for (const synchronous of [false, true]) {
  test(
    [
      `given a request that ${synchronous ? 'throws' : 'rejects'} offline`,
      'when requesting current colours',
      'it should resolve to an offline problem',
    ].join(', '),
    async () => {
      // given
      const fetchColors = createFetchCurrentColors(() => {
        if (synchronous) throw new Error('offline')
        return Promise.reject(new Error('offline'))
      })
      // when
      const actual = await fetchColors('main', 'run')
      // then
      expect(actual).toEqual(noColors('offline'))
    },
  )
}
