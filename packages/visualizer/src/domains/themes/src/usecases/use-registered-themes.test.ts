import { expect, test } from 'bun:test'
import { createServer } from 'node:http'
import { act, createElement } from 'react'
import {
  mount,
  reply,
  serveApi,
  until,
} from '@/lib/testing/component-fixture.test'
import { BUILTIN_THEMES } from '../typedefs/registered-theme'
import { useRegisteredThemes } from './use-registered-themes'

const Probe = () =>
  createElement(
    'output',
    undefined,
    useRegisteredThemes()
      .map((theme) => theme.label)
      .join('|'),
  )

const settled = () =>
  act(() =>
    (
      window as unknown as import('happy-dom').Window
    ).happyDOM.waitUntilComplete(),
  )

const themes = [
  { name: 'midnight', label: 'Midnight', builtin: false, css: ':root{}' },
]
const builtinLabels = BUILTIN_THEMES.map((theme) => theme.label).join('|')

const holdingServer = async () => {
  let received = 0
  let dropped = 0
  const server = createServer((_incoming, response) => {
    received += 1
    response.on('close', () => {
      if (!response.writableEnded) dropped += 1
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('No holding server address')
  return {
    url: `http://127.0.0.1:${address.port}/`,
    received: () => received,
    dropped: () => dropped,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

test(
  [
    'given registered themes that have not arrived yet',
    'when the hook mounts',
    'it should offer the built-in themes so the picker is never empty',
  ].join(', '),
  async () => {
    // given
    const gate = Promise.withResolvers<void>()
    await using api = await serveApi({
      'GET /api/themes': async () => {
        await gate.promise
        return reply({ themes })
      },
    })

    // when
    await using view = await mount(createElement(Probe), api.url)

    // then
    try {
      expect(view.container.textContent).toBe(builtinLabels)
    } finally {
      gate.resolve()
      await settled()
    }
  },
)

test(
  [
    'given a server that answers with registered themes',
    'when the hook mounts',
    'it should replace the built-in list with the registered one',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({
      'GET /api/themes': reply({ themes }),
    })

    // when
    await using view = await mount(createElement(Probe), api.url)
    await settled()

    // then
    expect(view.container.textContent).toBe('Midnight')
  },
)

for (const { given, response } of [
  {
    given: 'a server that answers with an error status',
    response: reply({}, 500),
  },
  {
    given: 'a server that answers with a body that is not JSON',
    response: reply('not json'),
  },
  {
    given: 'a server that reports a registration problem and no themes',
    response: reply({ problem: 'Invalid theme registration' }),
  },
]) {
  test(
    [
      `given ${given}`,
      'when the hook mounts',
      'it should keep the built-in themes',
    ].join(', '),
    async () => {
      // given
      await using api = await serveApi({ 'GET /api/themes': response })

      // when
      await using view = await mount(createElement(Probe), api.url)
      await settled()

      // then
      expect(view.container.textContent).toBe(builtinLabels)
    },
  )
}

test(
  [
    'given a request for registered themes the server has not answered',
    'when the component renders again and then unmounts',
    'it should keep the one request open across the render and cancel it on unmount',
  ].join(', '),
  async () => {
    // given
    await using api = await holdingServer()
    await using view = await mount(createElement(Probe), api.url)
    await until(() => api.received() === 1)

    // when
    await view.render(createElement(Probe))

    // then
    expect(api.received()).toBe(1)
    expect(api.dropped()).toBe(0)

    // when
    await view.render(null)
    await until(() => api.dropped() === 1)

    // then
    expect(api.received()).toBe(1)
    expect(api.dropped()).toBe(1)
  },
)
