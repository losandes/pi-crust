import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { sendResume } from './send-resume'

for (const note of ['watch the flaky test', undefined])
  test(
    [
      'given a stopped run',
      `when resuming with ${note ?? 'no note'}`,
      'it should post its note and workspace scope',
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
        const result =
          note === undefined
            ? await sendResume('run-4')
            : await sendResume('run-3', 'beta', note)
        // then
        expect(result).toEqual({ ok: true, data: {} })
        expect(request).toEqual({
          url:
            note === undefined
              ? '/api/sessions/run-4/resume'
              : '/api/sessions/run-3/resume?workspace=beta',
          body: { note: note ?? '' },
        })
      } finally {
        await GlobalRegistrator.unregister()
        await server.stop(true)
      }
    },
  )
