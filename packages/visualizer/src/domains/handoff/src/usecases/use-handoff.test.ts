import { expect, test } from 'bun:test'
import { createElement } from 'react'
import type { EventRow } from '@/domains/events'
import {
  eventRow,
  mount,
  reply,
  serveApi,
  shows,
  until,
} from '@/lib/testing/component-fixture.test'
import { useHandoff } from './use-handoff'

const Probe = ({
  runId,
  events,
}: Readonly<{ runId: string; events: readonly EventRow[] }>) => {
  const files = useHandoff(runId, 'fixture', events)
  return createElement(
    'output',
    {},
    files === undefined ? 'unknown' : JSON.stringify(files),
  )
}

test(
  [
    'given a handoff listing',
    'when an artifact observation arrives',
    'it should refresh on the write signal rather than unrelated log events',
  ].join(', '),
  async () => {
    // given
    const runId = 'handoff-hook-refresh'
    let reads = 0
    await using api = await serveApi({
      [`GET /api/sessions/${runId}/handoff`]: () => {
        reads += 1
        return reply([
          {
            path: 'context_handoff/result.md',
            title: `snapshot-${reads}`,
            bytes: 10,
            modified_at: '',
          },
        ])
      },
    })
    await using view = await mount(
      createElement(Probe, { runId, events: [] }),
      api.url,
    )
    await shows(view.container, 'snapshot-1')
    // when
    await view.render(
      createElement(Probe, { runId, events: [eventRow(runId, 1)] }),
    )
    // then
    expect(reads).toBe(1)
    // when
    await view.render(
      createElement(Probe, {
        runId,
        events: [eventRow(runId, 1), eventRow(runId, 2, { type: 'artifacts' })],
      }),
    )
    // then
    await shows(view.container, 'snapshot-2')
    expect(reads).toBe(2)
    expect(
      api.requests.some(
        (request) =>
          request.url === `/api/sessions/${runId}/handoff?workspace=fixture`,
      ),
    ).toBe(true)
  },
)

test(
  [
    'given a known listing and then malformed listing data',
    'when the next fetch rejects',
    'it should mark the directory unknown rather than empty or stale',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({
      'GET /api/sessions/handoff-hook-good/handoff': reply([
        {
          path: 'context_handoff/result.md',
          title: 'known-result',
          bytes: 10,
          modified_at: '',
        },
      ]),
      'GET /api/sessions/handoff-hook-error/handoff': reply('not JSON'),
    })
    await using view = await mount(
      createElement(Probe, { runId: 'handoff-hook-good', events: [] }),
      api.url,
    )
    await shows(view.container, 'known-result')
    // when
    await view.render(
      createElement(Probe, { runId: 'handoff-hook-error', events: [] }),
    )
    // then
    await until(() => view.container.textContent === 'unknown')
  },
)

test(
  [
    'given an API without the listing endpoint',
    'when mounting the handoff reader',
    'it should retain an unknown listing',
  ].join(', '),
  async () => {
    // given
    const runId = 'handoff-hook-old-api'
    await using api = await serveApi({})
    // when
    await using view = await mount(
      createElement(Probe, { runId, events: [] }),
      api.url,
    )
    await until(() =>
      api.requests.some((request) => request.url.includes('/handoff')),
    )
    // then
    expect(view.container.textContent).toBe('unknown')
  },
)
