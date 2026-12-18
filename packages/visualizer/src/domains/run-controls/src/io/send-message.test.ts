import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { reply, serveApi } from '@/lib/testing/component-fixture.test'
import { sendMessage } from './send-message'

test(
  [
    'given run-controls::sendMessage',
    'when told to steer a running agent with a workspace',
    'it should POST the kind, message and workspace scope to /messages',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({
      'POST /api/sessions/run-1/messages': reply({}),
    })
    GlobalRegistrator.register({ url: api.url })
    try {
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
    } finally {
      await GlobalRegistrator.unregister()
    }
  },
)
