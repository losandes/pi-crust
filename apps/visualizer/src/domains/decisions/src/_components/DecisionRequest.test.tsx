import { expect, test } from 'bun:test'
import {
  mount,
  reply,
  serveApi,
  shows,
  until,
} from '@/lib/testing/component-fixture.test'
import { DecisionRequest } from './DecisionRequest'

test(
  [
    'given a waiting run with a recorded question',
    'when its status changes after the question is shown',
    'it should render the scoped request and clear it once the run continues',
  ].join(', '),
  async () => {
    // given
    const runId = 'decision-request-present'
    await using api = await serveApi({
      [`GET /api/sessions/${runId}/decision-request`]: reply({
        present: true,
        markdown: '# Confirm delivery\n\nReview the remaining findings.',
      }),
    })
    await using view = await mount(
      <DecisionRequest
        runId={runId}
        status="waiting"
        workspace="my tree"
        standalone
      />,
      api.url,
    )
    // when
    await shows(view.container, 'Confirm delivery')
    // then
    expect(view.container.textContent).toContain(
      'Review the remaining findings.',
    )
    expect(
      view.container.querySelector('section')?.getAttribute('aria-label'),
    ).toBe('what this run is asking')
    expect(
      api.requests.some(
        (request) =>
          request.url ===
          `/api/sessions/${runId}/decision-request?workspace=my%20tree`,
      ),
    ).toBe(true)
    // when
    await view.render(<DecisionRequest runId={runId} status="running" />)
    // then
    await until(() => view.container.textContent === '')
  },
)

test(
  [
    'given a displayed question and a later unavailable request',
    'when the request fails',
    'it should clear the old question without breaking the controls around it',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({
      'GET /api/sessions/decision-request-good/decision-request': reply({
        present: true,
        markdown: 'Question before the failure',
      }),
      'GET /api/sessions/decision-request-failed/decision-request': reply(
        { error: 'unavailable' },
        500,
      ),
      'GET /api/sessions/decision-request-missing/decision-request': reply({
        present: false,
      }),
    })
    await using view = await mount(
      <DecisionRequest runId="decision-request-good" status="waiting" />,
      api.url,
    )
    await shows(view.container, 'Question before the failure')
    // when
    await view.render(
      <DecisionRequest runId="decision-request-failed" status="waiting" />,
    )
    // then
    await until(() => view.container.textContent === '')
    // when
    await view.render(
      <DecisionRequest runId="decision-request-missing" status="waiting" />,
    )
    // then
    await until(() =>
      api.requests.some((request) =>
        request.url.includes('decision-request-missing'),
      ),
    )
    expect(view.container.textContent).toBe('')
  },
)
