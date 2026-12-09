import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { sendConsult } from './send-consult'
import { sendMessage } from './send-message'

/*
 * Each of these is a thin `post()` wrapper (see lib/api-client/src/client.ts
 * for the settlement contract itself). These tests exist to prove each one
 * builds the URL and body `RunControls` depends on — not to re-test `post`.
 */

const serveApi = (body: unknown) => {
  let requests: readonly Readonly<{ url: string; body: unknown }>[] = []
  const respond = Response.json.bind(Response)
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url)
      requests = [
        ...requests,
        { url: url.pathname + url.search, body: await request.json() },
      ]
      return respond(body)
    },
  })
  GlobalRegistrator.register({ url: server.url.href })
  return {
    get requests() {
      return requests
    },
    [Symbol.asyncDispose]: async () => {
      await GlobalRegistrator.unregister()
      await server.stop(true)
    },
  }
}

test(
  [
    'given run-controls::sendMessage',
    'when told to steer a running agent with a workspace',
    'it should POST the kind, message and workspace scope to /messages',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({})

    // when
    const result = await sendMessage('run-1', 'steer', 'go left', 'alpha')

    // then
    expect(api.requests[0]?.url).toBe(
      '/api/sessions/run-1/messages?workspace=alpha',
    )
    expect(api.requests[0]?.body).toEqual({
      kind: 'steer',
      message: 'go left',
      from: 'the web app',
    })
    expect(result).toEqual({ ok: true, data: {} })
  },
)

test(
  [
    'given run-controls::sendConsult',
    'when asking a finished activity a question',
    'it should POST the mode and question to that activity\u2019s consult endpoint',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({ started: true })

    // when
    await sendConsult('run-2', 'build', 'ask', 'why did this fail?')

    // then
    expect(api.requests[0]?.url).toBe(
      '/api/sessions/run-2/activities/build/consult',
    )
    expect(api.requests[0]?.body).toEqual({
      mode: 'ask',
      question: 'why did this fail?',
    })
  },
)
