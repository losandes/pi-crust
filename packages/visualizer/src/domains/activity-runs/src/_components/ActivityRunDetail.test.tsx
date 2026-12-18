import { expect, test } from 'bun:test'
import { createServer } from 'node:http'
import { text as requestText } from 'node:stream/consumers'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, type ComponentProps, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Envelope } from '@/domains/decisions'
import type { EventRow } from '@/domains/events'
import type { ActivityRun, GateResult } from '../typedefs/activity-run'
import { ActivityRunDetail } from './ActivityRunDetail'

type TProps = ComponentProps<typeof ActivityRunDetail>
type TReply = Readonly<{ status: number; body: unknown }>
type TRequest = Readonly<{ method: string; url: string; body: unknown }>
const reply = (body: unknown, status = 200): TReply => ({ status, body })

const serveApi = async (routes: Readonly<Record<string, TReply>>) => {
  let requests: readonly TRequest[] = []
  const server = createServer(async (request, response) => {
    const raw = await requestText(request)
    const method = request.method ?? 'GET'
    const url = request.url ?? '/'
    const path = new URL(url, 'http://fixture').pathname
    requests = [
      ...requests,
      { method, url, body: raw === '' ? undefined : JSON.parse(raw) },
    ]
    const result =
      method === 'GET' && path === '/api/health'
        ? reply({ redact_paths: false })
        : (routes[`${method} ${path}`] ??
          reply({ error: 'unknown fixture route' }, 404))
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
    throw new Error('No local API address')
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

const mount = async (props: TProps, url: string) => {
  GlobalRegistrator.register({ url })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const render = async (next: TProps): Promise<void> => {
    await act(() => {
      root.render(createElement(ActivityRunDetail, next))
    })
  }
  await render(props)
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

const element = (root: ParentNode, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Missing element: ${selector}`)
  return found
}
const button = (root: ParentNode, label: string): HTMLButtonElement => {
  const found = Array.from(
    root.querySelectorAll<HTMLButtonElement>('button'),
  ).find((candidate) => candidate.textContent?.includes(label))
  if (!found) throw new Error(`Missing button: ${label}`)
  return found
}
const tab = (root: ParentNode, label: string): HTMLButtonElement => {
  const found = Array.from(
    root.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ).find((candidate) => candidate.textContent?.trim().startsWith(label))
  if (!found) throw new Error(`Missing tab: ${label}`)
  return found
}
const click = async (target: HTMLElement): Promise<void> => {
  await act(() => {
    target.click()
  })
}
const shows = async (container: HTMLElement, text: string): Promise<void> => {
  const deadline = Date.now() + 3000
  while (!container.textContent?.includes(text) && Date.now() < deadline)
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
  expect(container.textContent).toContain(text)
}

// Invoke the controlled input's registered React handler, as the run-controls family does.
const type = async (container: HTMLElement, value: string): Promise<void> => {
  const textarea = element(container, 'textarea')
  const key = Object.keys(textarea).find((name) =>
    name.startsWith('__reactProps$'),
  )
  if (key === undefined) throw new Error('Missing React textarea props')
  const props = Reflect.get(textarea, key) as Readonly<{
    onChange: (event: unknown) => void
  }>
  await act(() => {
    props.onChange({ target: { value } })
  })
}

const activity = (
  runId: string,
  overrides: Readonly<Partial<ActivityRun>> = {},
): ActivityRun => ({
  activity_run_id: `${runId}-build`,
  run_id: runId,
  seq: 1,
  name: 'build',
  kind: 'agent',
  owner: 'builder',
  description: 'Build the retention policy',
  status: 'success',
  error: '',
  started_at: '2026-12-03T15:40:00Z',
  ended_at: '2026-12-03T15:41:00Z',
  ...overrides,
})
const event = (
  row: ActivityRun,
  rowid: number,
  overrides: Readonly<Partial<EventRow>> = {},
): EventRow => ({
  rowid,
  event_id: `${row.run_id}-${rowid}`,
  run_id: row.run_id,
  activity_run_id: row.activity_run_id,
  parent_id: '',
  type: 'log',
  name: `event-${rowid}`,
  payload_json: '',
  tokens: 0,
  started_at: '2026-12-03T15:40:00Z',
  ended_at: '',
  ...overrides,
})
const gate = (
  row: ActivityRun,
  id: number,
  overrides: Readonly<Partial<GateResult>> = {},
): GateResult => ({
  id,
  run_id: row.run_id,
  activity_run_id: row.activity_run_id,
  gate: `gate-${id}`,
  passed: 1,
  violations_json: '[]',
  checks_json: '[]',
  created_at: '2026-12-03T15:40:00Z',
  ...overrides,
})
const propsFor = (
  row: ActivityRun,
  overrides: Readonly<Partial<TProps>> = {},
): TProps => ({
  activityRun: row,
  runId: row.run_id,
  runStatus: 'fail',
  events: [],
  envelopes: [],
  gates: [],
  activityRuns: [row],
  onClose: () => undefined,
  ...overrides,
})

test(
  [
    'given a gate result with no recorded verdict',
    'when opening the context gates',
    'it should mark both the result and the gates heading as failed',
  ].join(', '),
  async () => {
    // given
    const row = activity('detail-unrecorded-verdict', { kind: 'code' })
    const gates = [gate(row, 1, { passed: JSON.parse('null') })]
    await using api = await serveApi({})
    await using view = await mount(propsFor(row, { gates }), api.url)
    // when
    await click(tab(view.container, 'context'))
    const heading = button(view.container, 'gates')
    await click(heading)
    // then
    expect(element(heading, '[data-testid="gates-verdict"]').textContent).toBe(
      '✗',
    )
    expect(button(view.container, 'gate-1').textContent).toContain('✗')
  },
)

test(
  [
    'given gate results belonging to two Activity Runs',
    'when selecting each run',
    'it should count and judge only that run’s gates',
  ].join(', '),
  async () => {
    // given
    const row = activity('detail-selected-gates', { kind: 'code' })
    const other = { ...row, activity_run_id: 'other-build' }
    const gates = [gate(row, 1), gate(row, 2), gate(other, 3, { passed: 0 })]
    await using api = await serveApi({})
    await using view = await mount(propsFor(row, { gates }), api.url)
    // when
    await click(tab(view.container, 'context'))
    const first = button(view.container, 'gates')
    // then
    expect(first.textContent).toContain('(2)')
    expect(element(first, '[data-testid="gates-verdict"]').textContent).toBe(
      '✓',
    )
    // when
    await view.render(propsFor(other, { gates }))
    await click(tab(view.container, 'context'))
    // then
    const second = button(view.container, 'gates')
    expect(second.textContent).toContain('(1)')
    expect(element(second, '[data-testid="gates-verdict"]').textContent).toBe(
      '✗',
    )
  },
)

test(
  [
    'given expanded gates whose results all passed',
    'when a failing result arrives for the selected run',
    'it should list the new result and change the overall verdict in the same render',
  ].join(', '),
  async () => {
    // given
    const row = activity('detail-live-gates', { kind: 'code' })
    const gates = [gate(row, 1), gate(row, 2)]
    await using api = await serveApi({})
    await using view = await mount(propsFor(row, { gates }), api.url)
    await click(tab(view.container, 'context'))
    await click(button(view.container, 'gates'))
    expect(
      element(view.container, '[data-testid="gates-verdict"]').textContent,
    ).toBe('✓')
    // when
    await view.render(
      propsFor(row, { gates: [...gates, gate(row, 3, { passed: 0 })] }),
    )
    // then
    expect(button(view.container, 'gate-3').textContent).toContain('✗')
    const heading = button(view.container, 'gates')
    expect(heading.textContent).toContain('(3)')
    expect(element(heading, '[data-testid="gates-verdict"]').textContent).toBe(
      '✗',
    )
  },
)

test(
  [
    'given narrated turns around a tool-only turn with a steer',
    'when opening the chat and events tabs',
    'it should preserve turn numbers and message order while listing every event',
  ].join(', '),
  async () => {
    // given
    const row = activity('detail-silent-turn')
    const events = [
      event(row, 1, {
        type: 'narration',
        started_at: '2026-12-03T15:40:01Z',
        payload_json: JSON.stringify({
          turn: 1,
          channel: 'text',
          text: 'first passage',
        }),
      }),
      event(row, 2, {
        type: 'tool_call',
        name: 'bash: silent turn',
        started_at: '2026-12-03T15:40:02Z',
        payload_json: JSON.stringify({
          turn: 2,
          tool: 'bash',
          ok: true,
          args: { command: 'check' },
        }),
      }),
      event(row, 3, {
        type: 'log',
        name: 'inbox_steer',
        started_at: '2026-12-03T15:40:02.500Z',
        payload_json: JSON.stringify({
          kind: 'steer',
          message: 'steer note',
          from: 'alice',
        }),
      }),
      event(row, 4, {
        type: 'narration',
        started_at: '2026-12-03T15:40:03Z',
        payload_json: JSON.stringify({
          turn: 3,
          channel: 'text',
          text: 'third passage',
        }),
      }),
    ]
    await using api = await serveApi({})
    // when
    await using view = await mount(propsFor(row, { events }), api.url)
    // then
    const cards = [
      ...element(
        view.container,
        '[data-testid="narration-scroller"]',
      ).querySelectorAll('article'),
    ]
    expect(cards.map((card) => card.querySelector('p')?.textContent)).toEqual([
      'first passage',
      'steer note',
      'third passage',
    ])
    expect(
      cards.map((card) =>
        card.querySelector('span')?.firstChild?.textContent?.trim(),
      ),
    ).toEqual(['turn 1', 'alice', 'turn 3'])
    // when
    await click(tab(view.container, 'events'))
    // then
    expect(tab(view.container, 'events').textContent).toContain('(4)')
    const rows = [
      ...element(
        view.container,
        '[data-testid="activity-run-events"]',
      ).querySelectorAll('button'),
    ]
    expect(rows).toHaveLength(events.length)
    expect(
      rows.map((item) => item.textContent?.includes('bash: silent turn')),
    ).toEqual([false, true, false, false])
  },
)

const mixedEvents = (row: Readonly<ActivityRun>): EventRow[] => [
  event(row, 1, { type: 'agent_start', name: 'builder' }),
  event(row, 2, { type: 'activity_run_start', name: 'build' }),
  event(row, 3, { type: 'handoff', name: 'plan.md' }),
  event(row, 4, { type: 'gate_pass', name: 'source-check' }),
  event(row, 5, { type: 'log', name: 'progress note' }),
  event(row, 6, { type: JSON.parse('null'), name: 'untyped' }),
  event(row, 7, {
    type: 'tool_call',
    name: 'read: plan.md',
    payload_json: JSON.stringify({
      tool: 'read',
      args: { file_path: 'plan.md' },
      ok: true,
    }),
  }),
  event(row, 8, {
    type: 'tool_call',
    name: 'read: notes.md',
    payload_json: JSON.stringify({
      tool: 'read',
      args: { file_path: 'notes.md' },
    }),
  }),
  event(row, 9, {
    type: 'tool_call',
    name: 'legacy-tool',
    payload_json: '"legacy tool payload"',
  }),
  event(row, 10, {
    type: 'tool_call',
    name: 'bash: verify-retention',
    payload_json: JSON.stringify({
      tool: 'bash',
      args: { command: 'verify-retention' },
      result_snippet: 'exit status 1',
      ok: false,
    }),
  }),
  event(row, 11, { type: 'error', name: 'agent crashed' }),
  event(row, 12, { type: 'gate_fail', name: 'plan-review' }),
  event(row, 13, { type: 'agent_end', name: 'builder' }),
  event(row, 14, { type: 'activity_run_end', name: 'build' }),
]

test(
  [
    'given an Activity Run whose events include failures and non-failures',
    'when opening its events tab',
    'it should colour red only the summaries of the rows that record a failure',
  ].join(', '),
  async () => {
    // given
    const row = activity('detail-event-colours', {
      kind: 'code',
      owner: 'quality',
    })
    const events = mixedEvents(row)
    await using api = await serveApi({
      [`GET /api/sessions/${row.run_id}/handoff`]: reply([]),
    })
    await using mounted = await mount(propsFor(row, { events }), api.url)

    // when
    await click(tab(mounted.container, 'events'))
    const eventList = element(
      mounted.container,
      '[data-testid="activity-run-events"]',
    )
    const rows = Array.from(
      eventList.querySelectorAll<HTMLButtonElement>('button'),
    )
    const actual = rows.map((rowButton, index) => ({
      name: events[index]?.name,
      colour: Array.from(
        element(rowButton, '[data-testid="event-summary"]').classList,
      ).filter((name) => name.startsWith('text-')),
    }))
    const expected = [
      { name: 'builder', colour: [] },
      { name: 'build', colour: [] },
      { name: 'plan.md', colour: [] },
      { name: 'source-check', colour: [] },
      { name: 'progress note', colour: [] },
      { name: 'untyped', colour: [] },
      { name: 'read: plan.md', colour: [] },
      { name: 'read: notes.md', colour: [] },
      { name: 'legacy-tool', colour: [] },
      { name: 'bash: verify-retention', colour: ['text-red'] },
      { name: 'agent crashed', colour: ['text-red'] },
      { name: 'plan-review', colour: ['text-red'] },
      { name: 'builder', colour: [] },
      { name: 'build', colour: [] },
    ]

    // then
    expect(rows).toHaveLength(events.length)
    expect(
      rows.map((rowButton, index) =>
        rowButton.textContent?.includes(events[index]?.type ?? ''),
      ),
    ).toEqual(events.map(() => true))
    expect(actual).toEqual(expected)
  },
)

test([
  'given an agent Activity Run with everything recorded',
  'when inspecting its tabs and sending a question',
  'it should show the recorded context and echo an accepted consult before its event arrives',
].join(', '), async () => {
  // given
  const row = activity('detail-recorded-agent')
  const events = [
    event(row, 1, {
      type: 'agent_start',
      name: 'builder',
      payload_json: JSON.stringify({
        coding_agent: 'pi',
        model: 'anthropic/claude-sonnet-4-5',
        thinking: 'high',
        tools: ['read', 'bash'],
        harness_engineering: ['path-policy', 'run-context'],
        purpose: 'Implement the authorised retention policy',
        session_id: 'session-recorded-builder',
        color: '#ffee00',
      }),
    }),
    event(row, 2, {
      type: 'tool_call',
      name: 'read',
      tokens: 19,
      payload_json: JSON.stringify({
        tool: 'read',
        args: { file_path: 'plan.md' },
        result_snippet: 'successful tool result',
        ok: true,
        duration_ms: 17,
      }),
    }),
    event(row, 3, {
      type: 'tool_call',
      name: 'bash',
      payload_json: JSON.stringify({
        tool: 'bash',
        args: { command: 'verify-retention' },
        result_snippet: 'failing tool result',
        ok: false,
      }),
    }),
    event(row, 4, {
      type: 'tool_call',
      name: 'legacy-tool',
      payload_json: '"legacy tool payload"',
    }),
    event(row, 5, {
      name: 'with-payload',
      payload_json: '{"info":"recorded log payload"}',
    }),
    event(row, 6, { name: 'without-payload' }),
    event(row, 7, {
      type: 'agent_end',
      name: 'builder',
      payload_json: JSON.stringify({
        cost: 0.5,
        usage: {
          input_tokens: 10,
          output_tokens: 20,
          reasoning_tokens: 5,
          cache_read_tokens: 30,
          cache_write_tokens: 40,
          total_tokens: 100,
          input_cost: 0.1,
          output_cost: 0.2,
          cache_read_cost: 0.05,
          cache_write_cost: 0.15,
          total_cost: 0.5,
        },
      }),
    }),
  ]
  const gates = [
    gate(row, 1, {
      gate: 'source-check',
      checks_json: JSON.stringify([
        { item: 'source.ts', ok: true, note: 'source inspected' },
      ]),
    }),
    gate(row, 2, {
      gate: 'test-check',
      passed: 0,
      violations_json: '["repair the failed check"]',
      checks_json: JSON.stringify([
        {
          item: 'retention test',
          ok: false,
          note: 'first evidence line\nsecond evidence line',
        },
        { item: 'formatting', ok: true, note: '' },
      ]),
    }),
    // Historical API rows use JSON null for checks that were never recorded.
    gate(row, 3, { gate: 'legacy-pass', checks_json: JSON.parse('null') }),
    gate(row, 4, {
      gate: 'legacy-fail',
      passed: 0,
      checks_json: JSON.parse('null'),
      violations_json: '["legacy violation"]',
    }),
    gate(row, 5, { gate: 'empty-checks' }),
  ]
  const envelopes: readonly Envelope[] = [
    {
      envelope_id: 'valid-output',
      run_id: row.run_id,
      activity_run_id: row.activity_run_id,
      agent: 'builder',
      output_type: 'BuildOutput',
      valid: 1,
      created_at: '2026-12-03T15:41:00Z',
      payload_json: JSON.stringify({
        status: 'success',
        summary: 'Implemented retention',
        artifacts: ['context_handoff/plan.md'],
        notes_for_next_agent: 'Review the retention plan',
        facts: [],
        decisions: [],
        assumptions: [],
        unresolved: [],
        risks: [],
        objective_met: { met: true, evidence: 'fixture verification' },
        regress_to: { activity: '', because: '' },
        changed_files: [],
        commit_message: 'Implement retention',
        disputes: [],
      }),
    },
    {
      envelope_id: 'invalid-output',
      run_id: row.run_id,
      activity_run_id: row.activity_run_id,
      agent: 'builder',
      output_type: 'BuildOutput',
      valid: 0,
      created_at: '2026-12-03T15:41:01Z',
      payload_json: '{"summary":"invalid output fixture"}',
    },
  ]
  await using api = await serveApi({
    [`GET /api/sessions/${row.run_id}/agents/builder/prompts`]: reply({
      system: '# System instructions\nUse the recorded policy.',
      user: '# User request\nImplement retention.',
    }),
    [`GET /api/sessions/${row.run_id}/handoff`]: reply([
      {
        path: 'context_handoff/plan.md',
        title: 'Retention plan',
        bytes: 64,
        modified_at: '2026-12-03T15:41:00Z',
      },
    ]),
    [`GET /api/sessions/${row.run_id}/handoff/plan.md`]: reply(
      '# Retention plan\n\nThe authorised window is 90 days.',
    ),
    [`POST /api/sessions/${row.run_id}/activities/build/consult`]: reply({
      started: true,
    }),
  })
  let closed = 0
  const props = propsFor(row, {
    events,
    gates,
    envelopes,
    workspace: 'fixture',
    onClose: () => {
      closed += 1
    },
  })
  await using mounted = await mount(props, api.url)
  const { container } = mounted

  // when
  // then — each tab responds to selection, starting with the conversation.
  expect(tab(container, 'chat').getAttribute('aria-selected')).toBe('true')
  for (const name of ['chat', 'highlights', 'context', 'events']) {
    await click(tab(container, name))
    expect(tab(container, name).getAttribute('aria-selected')).toBe('true')
  }
  await click(tab(container, 'highlights'))
  await shows(container, 'Retention plan')
  const card = Array.from(
    container.querySelectorAll<HTMLElement>('[role="button"]'),
  ).find((candidate) => candidate.textContent?.includes('Retention plan'))
  if (!card) throw new Error('Missing reported document card')
  await click(card)
  const dialog = element(container, 'dialog')
  await shows(dialog, 'The authorised window is 90 days.')
  expect(dialog.hasAttribute('open')).toBe(true)
  await click(button(dialog, 'close'))
  expect(dialog.hasAttribute('open')).toBe(false)

  await click(tab(container, 'context'))
  const context = element(container, '[data-testid="activity-run-context"]')
  for (const section of [
    'agent config',
    'description',
    'compiled prompts',
    'gates',
    'cost',
    'outputs',
  ])
    await click(button(context, section))
  for (const value of [
    'pi',
    'high',
    'read',
    'bash',
    'path-policy',
    'run-context',
    'Implement the authorised retention policy',
    'session-recorded-builder',
    'Build the retention policy',
  ])
    expect(context.textContent).toContain(value)
  expect(
    context.querySelector('[title="anthropic/claude-sonnet-4-5"]'),
  ).toBeTruthy()
  await shows(context, 'system prompt')
  await shows(context, 'user prompt')
  for (const [label, heading, raw] of [
    ['system prompt', 'System instructions', '# System instructions'],
    ['user prompt', 'User request', '# User request'],
  ]) {
    const panel = button(context, label).parentElement
    if (!panel) throw new Error(`Missing prompt panel: ${label}`)
    await click(button(panel, label))
    expect(element(panel, 'h1').textContent).toBe(heading)
    await click(button(panel, 'raw'))
    expect(element(panel, 'pre').textContent).toContain(raw)
    await click(button(panel, 'rendered'))
    expect(element(panel, 'h1').textContent).toBe(heading)
  }
  expect(element(context, '[data-testid="gates-verdict"]').textContent).toBe(
    '✗',
  )
  for (const name of ['source-check', 'test-check', 'empty-checks'])
    await click(button(context, name))
  for (const value of [
    'source inspected',
    'retention test',
    'first evidence line\nsecond evidence line',
    'formatting',
    'repair the failed check',
    'legacy-pass',
    'legacy-fail',
    'legacy violation',
    'nothing to check — the gate inspected no items',
  ])
    expect(context.textContent).toContain(value)
  const costs = element(context, 'table')
  for (const label of [
    'input',
    'output',
    'thinking',
    'cache read',
    'cache write',
    'total',
  ])
    expect(costs.textContent).toContain(label)
  expect(costs.textContent).toContain('$0.5000')
  const validity = Array.from(context.querySelectorAll('span'))
    .map((span) => span.textContent)
    .filter((text) => text === 'valid' || text === 'invalid')
  expect(validity).toEqual(['valid', 'invalid'])
  expect(context.textContent).toContain('invalid output fixture')

  await click(tab(container, 'events'))
  const eventList = element(container, '[data-testid="activity-run-events"]')
  const rows = Array.from(
    eventList.querySelectorAll<HTMLButtonElement>('button'),
  )
  expect(rows).toHaveLength(events.length)
  for (const [index, rowButton] of rows.entries()) {
    await click(rowButton)
    const content = rowButton.parentElement?.textContent ?? ''
    if (index === 1) {
      expect(content).toContain('args')
      expect(content).toContain('plan.md')
      expect(content).toContain('result')
      expect(content).toContain('successful tool result')
    } else if (index === 2) {
      expect(content).toContain('failed')
      expect(content).toContain('verify-retention')
      expect(content).toContain('failing tool result')
    } else if (index === 3)
      expect(content).toContain('no detail available — legacy event payload')
    else if (index === 5) expect(content).toContain('no payload')
    else expect(content).toContain('payload')
  }

  await click(tab(container, 'chat'))
  const question = 'Why did you select 90 days?'
  await type(container, question)
  await click(button(container, 'ask'))
  await shows(
    element(container, '[data-testid="activity-run-thinking"]'),
    question,
  )
  expect(api.requests.find((request) => request.method === 'POST')).toEqual({
    method: 'POST',
    url: `/api/sessions/${row.run_id}/activities/build/consult?workspace=fixture`,
    body: { mode: 'ask', question },
  })
  await click(element(container, 'button[title="close"]'))
  expect(closed).toBe(1)
  await click(tab(container, 'events'))
  await mounted.render({
    ...props,
    activityRun: { ...row, activity_run_id: `${row.run_id}-another-attempt` },
  })
  expect(tab(container, 'chat').getAttribute('aria-selected')).toBe('true')
}, 10_000)

test(
  [
    'given a code Activity Run with nothing recorded',
    'when opening its context and events',
    'it should show its error and empty results without agent-only sections',
  ].join(', '),
  async () => {
    // given
    const row = activity('detail-empty-code', {
      kind: 'code',
      owner: 'quality',
      description: '',
      error: 'code verification failed',
      started_at: '',
      ended_at: '',
    })
    await using api = await serveApi({
      [`GET /api/sessions/${row.run_id}/handoff`]: reply([]),
    })
    await using mounted = await mount(propsFor(row), api.url)
    const { container } = mounted
    // when
    // then
    expect(container.textContent).toContain('code verification failed')
    expect(container.textContent).toContain(
      'this activity ran code, not an agent',
    )
    await click(tab(container, 'context'))
    const context = element(container, '[data-testid="activity-run-context"]')
    const heading = button(context, 'gates')
    expect(heading.textContent).toContain('(0)')
    expect(heading.querySelector('[data-testid="gates-verdict"]')).toBeNull()
    await click(heading)
    expect(heading.textContent).toContain('(0)')
    expect(heading.querySelector('[data-testid="gates-verdict"]')).toBeNull()
    await click(button(context, 'outputs'))
    expect(context.textContent).toContain('no gate results')
    expect(context.textContent).toContain('no outputs')
    for (const label of ['request', 'agent config', 'compiled prompts', 'cost'])
      expect(
        Array.from(context.querySelectorAll('button')).some((candidate) =>
          candidate.textContent?.includes(label),
        ),
      ).toBe(false)
    await click(tab(container, 'events'))
    expect(
      element(container, '[data-testid="activity-run-events"]').textContent,
    ).toContain('no events')
  },
)

test(
  [
    'given an engineer request followed by an agent with only a lump cost',
    'when selecting the agent’s context',
    'it should retain the request and tolerate legacy configuration, prompts and usage',
  ].join(', '),
  async () => {
    // given
    const row = activity('detail-request-and-legacy', {
      kind: 'engineer',
      name: 'request',
      owner: 'developer',
      description: '',
      status: 'running',
    })
    const request = event(row, 1, {
      name: 'request',
      payload_json: '{"input":"Implement the authorised policy"}',
    })
    await using api = await serveApi({
      [`GET /api/sessions/${row.run_id}/handoff`]: reply([]),
      [`GET /api/sessions/${row.run_id}/agents/builder/prompts`]: reply(
        { error: 'unavailable' },
        500,
      ),
    })
    await using mounted = await mount(
      propsFor(row, { events: [request] }),
      api.url,
    )
    const { container } = mounted
    // when
    // then
    expect(
      element(container, '[data-testid="activity-run-thinking"]').textContent,
    ).toContain('Implement the authorised policy')
    await click(tab(container, 'context'))
    const context = element(container, '[data-testid="activity-run-context"]')
    await click(button(context, 'request'))
    expect(context.textContent).toContain('Implement the authorised policy')
    const legacy = activity(row.run_id, {
      activity_run_id: `${row.run_id}-legacy-agent`,
      started_at: '',
      ended_at: '',
    })
    const events = [
      event(legacy, 2, {
        type: 'agent_start',
        name: 'builder',
        payload_json: '{"tools":null,"harness_engineering":[]}',
      }),
      event(legacy, 3, {
        type: 'agent_end',
        name: 'builder',
        tokens: 123,
        payload_json: '{"cost":0.25}',
      }),
    ]
    await mounted.render(propsFor(legacy, { events }))
    expect(tab(container, 'chat').getAttribute('aria-selected')).toBe('true')
    await click(tab(container, 'context'))
    for (const section of ['agent config', 'compiled prompts', 'cost'])
      await click(button(context, section))
    expect(context.textContent).toContain('all tools')
    expect(context.textContent).toContain('none')
    await shows(context, 'prompts unavailable')
    expect(context.textContent).toContain(
      'this run predates the per-component breakdown — only the total was recorded',
    )
    expect(element(context, 'table').textContent).toContain('123')
    expect(element(context, 'table').textContent).toContain('$0.2500')
  },
)

test(
  [
    'given an import with issue document and run sources',
    'when its highlights are opened',
    'it should list provenance and every file beside the ordinary document cards',
  ].join(', '),
  async () => {
    // given
    const row = activity('import-run', {
      name: 'import',
      kind: 'code',
      owner: 'pi-crust',
    })
    const files = [
      'identify.md',
      'plan.md',
      'steering.md',
      'imported-unattributed.md',
    ]
    const payload = {
      sources: [
        { kind: 'github-issue', address: 'issue', number: 212 },
        { kind: 'document', address: '/notes.md', sha256: 'digest' },
        { kind: 'run', address: 'deadbeef', run_id: 'deadbeef' },
      ],
      documents: [
        {
          source: 'issue',
          document: 'context_handoff/identify.md',
          status: 'imported',
          versions: [{ address: 'comment', posted_at: 'now', used: true }],
          appended: ['answer'],
        },
        {
          source: '/notes.md',
          document: 'context_handoff/plan.md',
          status: 'imported',
        },
        {
          source: 'deadbeef',
          document: 'context_handoff/steering.md',
          status: 'imported',
        },
      ],
      unattributed_status: 'imported',
      artifacts: files.map((file) => `context_handoff/${file}`),
    }
    const output = {
      activity_run_id: row.activity_run_id,
      run_id: row.run_id,
      valid: 1,
      agent: 'import',
      output_type: 'ImportOutput',
      payload_json: JSON.stringify(payload),
    } as Envelope
    await using api = await serveApi({
      [`GET /api/sessions/${row.run_id}/handoff`]: reply(
        files.map((file) => ({
          path: `context_handoff/${file}`,
          title: file,
          bytes: 10,
          modified_at: 'now',
        })),
      ),
    })
    await using mounted = await mount(
      propsFor(row, { envelopes: [output], workspace: 'fixture' }),
      api.url,
    )
    // when
    await click(tab(mounted.container, 'highlights'))
    await shows(mounted.container, 'identify.md')
    // then
    const section = element(mounted.container, '[aria-label="import"]')
    for (const text of [
      '#212',
      'comment',
      'used',
      'answer',
      '/notes.md',
      'digest',
      'deadbeef',
      ...files,
    ])
      expect(section.textContent).toContain(text)
    expect(section.querySelector('a')?.getAttribute('href')).toContain(
      'deadbeef',
    )
    const cards = mounted.container.querySelectorAll('[role="button"]')
    expect(
      Array.from(cards)
        .map((card) => card.textContent)
        .join(' '),
    ).toContain('steering.md')
  },
)
