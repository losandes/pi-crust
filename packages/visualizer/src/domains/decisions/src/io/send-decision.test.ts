import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { sendDecision } from './send-decision'

test(
  [
    'given a waiting run',
    'when sending reject through the decision API',
    'it should post the action, decision text and workspace scope',
  ].join(', '),
  async () => {
    // given
    let request: Readonly<{ url: string; body: unknown }> | undefined
    const respond = Response.json.bind(Response)
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async (incoming) => {
        const url = new URL(incoming.url)
        request = {
          url: url.pathname + url.search,
          body: await incoming.json(),
        }
        return respond({})
      },
    })
    GlobalRegistrator.register({ url: server.url.href })
    try {
      // when
      const result = await sendDecision('run-1', 'reject', 'stop here', 'alpha')
      // then
      expect(result.ok).toBe(true)
      expect(request).toEqual({
        url: '/api/sessions/run-1/decision?workspace=alpha',
        body: { action: 'reject', text: 'stop here', from: 'the web app' },
      })
    } finally {
      await GlobalRegistrator.unregister()
      await server.stop(true)
    }
  },
)
