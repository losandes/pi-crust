import { expect, test } from 'bun:test'
import {
  button,
  click,
  element,
  eventRow,
  mount,
  reply,
  serveApi,
  shows,
} from '@/lib/testing/component-fixture.test'
import type { Envelope, Session } from '../typedefs/handoff'
import { SessionContext } from './SessionContext'

const session = (runId: string): Session => ({
  run_id: runId,
  lifecycle: 'ship',
  request: 'Truncated session request',
  status: 'success',
  engineer: 'developer',
  started_at: '',
  ended_at: '',
  total_tokens: 0,
  total_cost: 0,
  archived: 0,
  workspace_root: '',
  branch: '',
  name: '',
  workspace: '',
})

test(
  [
    'given a full request log and a reported document',
    'when reading the session context and opening the document',
    'it should prefer the complete request and expose files from the recorded handoff directory',
  ].join(', '),
  async () => {
    // given
    const runId = 'session-context-rich'
    const events = [
      eventRow(runId, 1, { type: 'narration' }),
      eventRow(runId, 2, { payload_json: JSON.parse('null') }),
      eventRow(runId, 3, { payload_json: '{' }),
      eventRow(runId, 4, { payload_json: '7' }),
      eventRow(runId, 5, { payload_json: 'null' }),
      eventRow(runId, 6, { payload_json: '{"input":42}' }),
      eventRow(runId, 7, { payload_json: '{"input":" "}' }),
      eventRow(runId, 8, {
        name: 'request',
        payload_json:
          '{"input":"# Whole request\\n\\nImplement every acceptance criterion."}',
      }),
    ]
    const envelopes: readonly Envelope[] = [
      {
        envelope_id: 'session-output',
        run_id: runId,
        activity_run_id: `${runId}-build`,
        agent: 'builder',
        output_type: 'GenericOutput',
        valid: 1,
        created_at: '',
        payload_json:
          '{"status":"success","summary":"The session result","artifacts":["/custom/handoff/result.md"],"notes_for_next_agent":""}',
      },
    ]
    await using api = await serveApi({
      [`GET /api/sessions/${runId}/handoff`]: reply([
        {
          path: 'context_handoff/result.md',
          title: 'Session result',
          bytes: 64,
          modified_at: '',
        },
      ]),
      [`GET /api/sessions/${runId}/handoff/result.md`]: reply(
        '# Result\n\nEvery criterion is recorded.',
      ),
    })
    await using view = await mount(
      <SessionContext
        session={session(runId)}
        runId={runId}
        workspace="fixture"
        handoffDir="/custom/handoff"
        envelopes={envelopes}
        events={events}
      />,
      api.url,
    )
    // when
    await shows(view.container, 'Session result')
    // then
    expect(element(view.container, 'h1').textContent).toBe('Whole request')
    expect(view.container.textContent).toContain(
      'Implement every acceptance criterion.',
    )
    expect(view.container.textContent).not.toContain(
      'Truncated session request',
    )
    expect(view.container.textContent).toContain('files1')
    // when
    await click(element(view.container, '[role="button"]'))
    const dialog = element(view.container, 'dialog')
    // then
    await shows(dialog, 'Every criterion is recorded.')
    expect(dialog.hasAttribute('open')).toBe(true)
    // when
    await click(button(dialog, 'close'))
    // then
    expect(dialog.hasAttribute('open')).toBe(false)
  },
)

for (const scenario of [
  {
    runId: 'session-context-fallback',
    request: 'Fallback request',
    expected: 'Fallback request',
  },
  {
    runId: 'session-context-empty',
    request: JSON.parse('null'),
    expected: 'no prompt recorded',
  },
])
  test(
    [
      `given ${scenario.runId} without a usable request log`,
      'when reading its context',
      'it should show the session fallback or explain that no prompt exists',
    ].join(', '),
    async () => {
      // given
      await using api = await serveApi({
        [`GET /api/sessions/${scenario.runId}/handoff`]: reply([]),
      })
      const row = { ...session(scenario.runId), request: scenario.request }
      // when
      await using view = await mount(
        <SessionContext
          session={row}
          runId={row.run_id}
          workspace={undefined}
          handoffDir={undefined}
          envelopes={[]}
          events={[]}
        />,
        api.url,
      )
      // then
      expect(view.container.textContent).toContain(scenario.expected)
      expect(view.container.textContent).toContain('no documents')
    },
  )
