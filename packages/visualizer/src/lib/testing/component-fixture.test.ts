import { expect } from 'bun:test'
import { createServer } from 'node:http'
import { text as requestText } from 'node:stream/consumers'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Event as EventRow } from '@shared/types'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

export type TReply = Readonly<{ status: number; body: unknown }>
export type TRequest = Readonly<{ method: string; url: string; body: unknown }>
export const reply = (body: unknown, status = 200): TReply => ({ status, body })
export const serveApi = async (
  routes: Readonly<
    Record<string, TReply | ((request: TRequest) => TReply | Promise<TReply>)>
  >,
) => {
  let requests: readonly TRequest[] = []
  const server = createServer(async (incoming, response) => {
    const raw = await requestText(incoming)
    const request = {
      method: incoming.method ?? 'GET',
      url: incoming.url ?? '/',
      body: raw === '' ? undefined : JSON.parse(raw),
    }
    requests = [...requests, request]
    const path = new URL(request.url, 'http://fixture').pathname
    const route = routes[`${request.method} ${path}`]
    const result =
      path === '/api/health'
        ? reply({ redact_paths: false })
        : typeof route === 'function'
          ? await route(request)
          : (route ?? reply({ error: 'unknown fixture route' }, 404))
    response.writeHead(result.status, {
      'content-type':
        typeof result.body === 'string' ? 'text/plain' : 'application/json',
    })
    response.end(
      typeof result.body === 'string'
        ? result.body
        : JSON.stringify(result.body),
    )
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('No fixture server address')
  return {
    url: `http://127.0.0.1:${address.port}/`,
    get requests() {
      return requests
    },
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    },
  }
}

export const mount = async (
  node: ReactNode,
  url = 'http://fixture.invalid/',
) => {
  GlobalRegistrator.register({ url })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const render = async (next: ReactNode): Promise<void> => {
    await act(() => {
      root.render(next)
    })
  }
  await render(node)
  return {
    container,
    render,
    [Symbol.asyncDispose]: async () => {
      await act(() => {
        root.unmount()
      })
      container.remove()
      await GlobalRegistrator.unregister()
    },
  }
}
export const element = (root: ParentNode, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Missing element ${selector}`)
  return found
}
export const button = (root: ParentNode, label: string): HTMLButtonElement => {
  const found = Array.from(
    root.querySelectorAll<HTMLButtonElement>('button'),
  ).find((candidate) => candidate.textContent?.includes(label))
  if (!found) throw new Error(`Missing button ${label}`)
  return found
}
export const click = async (target: HTMLElement): Promise<void> => {
  await act(() => {
    target.click()
  })
}
export const until = async (condition: () => boolean): Promise<void> => {
  const deadline = Date.now() + 3000
  while (!condition() && Date.now() < deadline)
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
  expect(condition()).toBe(true)
}
export const shows = (container: HTMLElement, text: string): Promise<void> =>
  until(() => container.textContent?.includes(text) === true)

export const eventRow = (
  runId: string,
  rowid: number,
  overrides: Readonly<Partial<EventRow>> = {},
): EventRow => ({
  rowid,
  event_id: `${runId}-${rowid}`,
  run_id: runId,
  activity_run_id: `${runId}-activity`,
  parent_id: '',
  type: 'log',
  name: 'fixture',
  payload_json: '',
  tokens: 0,
  started_at: `2026-12-03T15:40:${String(rowid).padStart(2, '0')}Z`,
  ended_at: '',
  ...overrides,
})
