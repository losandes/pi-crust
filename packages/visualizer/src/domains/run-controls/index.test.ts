import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { sendResume } from './index'

test(
  [
    'given the public run controls API',
    'when sending a resume',
    'it should reach the scoped resume endpoint',
  ].join(', '),
  async () => {
    // given
    let url = ''
    const respond = Response.json.bind(Response)
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (incoming) => {
        const parsed = new URL(incoming.url)
        url = parsed.pathname + parsed.search
        return respond({})
      },
    })
    GlobalRegistrator.register({ url: server.url.href })
    try {
      // when
      const result = await sendResume('run-1', 'alpha')
      // then
      expect(result.ok).toBe(true)
      expect(url).toBe('/api/sessions/run-1/resume?workspace=alpha')
    } finally {
      await GlobalRegistrator.unregister()
      await server.stop(true)
    }
  },
)
