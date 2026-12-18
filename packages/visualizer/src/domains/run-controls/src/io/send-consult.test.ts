import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { reply, serveApi } from '@/lib/testing/component-fixture.test'
import { sendConsult } from './send-consult'

test(
  [
    'given run-controls::sendConsult',
    'when asking a finished activity a question',
    'it should POST the mode and question to that activity\u2019s consult endpoint',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({
      'POST /api/sessions/run-2/activities/build/consult': reply({
        started: true,
      }),
    })
    GlobalRegistrator.register({ url: api.url })
    try {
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
    } finally {
      await GlobalRegistrator.unregister()
    }
  },
)
