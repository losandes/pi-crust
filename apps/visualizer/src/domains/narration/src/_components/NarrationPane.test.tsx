import { expect, test } from 'bun:test'
import { act, type ComponentProps } from 'react'
import type { Envelope } from '@/domains/decisions'
import {
  button,
  click,
  element,
  eventRow,
  mount,
} from '@/lib/testing/component-fixture.test'
import { NarrationPane } from './NarrationPane'

type TProps = ComponentProps<typeof NarrationPane>
const propsFor = (
  runId: string,
  overrides: Readonly<Partial<TProps>> = {},
): TProps => ({
  runId,
  runStatus: 'fail',
  agent: 'builder',
  activityRunStatus: 'success',
  events: [],
  consults: [],
  ...overrides,
})
const output = (runId: string, payload_json: string): Envelope => ({
  envelope_id: `${runId}-output`,
  run_id: runId,
  activity_run_id: `${runId}-activity`,
  agent: 'builder',
  output_type: 'GenericOutput',
  valid: 1,
  created_at: '',
  payload_json,
})

test(
  [
    'given narrated turns, developer messages and consults',
    'when reading the conversation',
    'it should distinguish channels, code, human messages and the final outcome',
  ].join(', '),
  async () => {
    // given
    const runId = 'narration-rich'
    const events = [
      eventRow(runId, 1, {
        type: 'narration',
        payload_json: '{"channel":"thinking","text":"Untraced thinking"}',
      }),
      eventRow(runId, 2, {
        type: 'narration',
        payload_json: '{"turn":1,"channel":"text","text":"Plain agent prose"}',
      }),
      eventRow(runId, 3, {
        type: 'narration',
        payload_json: JSON.stringify({
          turn: 2,
          channel: 'text',
          text: 'Before JSON.\n```json\n{"ok":true}\n```\nAfter JSON.',
        }),
      }),
      eventRow(runId, 4, {
        type: 'narration',
        payload_json: JSON.stringify({
          turn: 3,
          channel: 'text',
          text: '```ts\nconst partial = true',
        }),
      }),
      eventRow(runId, 5, {
        type: 'narration',
        payload_json: JSON.stringify({
          turn: 4,
          channel: 'text',
          text: '```js\nconst value = 7\n```',
        }),
      }),
      eventRow(runId, 6, {
        name: 'steering_applied',
        payload_json: '{"text":"Standing constraint"}',
      }),
      eventRow(runId, 7, {
        name: 'inbox_steer',
        payload_json: '{"from":"developer","message":"Use the registry"}',
      }),
      eventRow(runId, 8, {
        name: 'inbox_follow_up',
        payload_json: '{"from":"developer","message":"After this turn"}',
      }),
      eventRow(runId, 9, {
        name: 'inbox_abort',
        payload_json: '{"from":"operator","message":""}',
      }),
    ]
    const props = propsFor(runId, {
      events,
      activityRunStatus: 'fail',
      envelope: output(runId, '{"summary":"Finished the retention change"}'),
      pendingMessage: { kind: 'steer', text: 'Pending live instruction' },
      pending: { mode: 'ask', question: 'A pending question' },
      consults: [
        {
          activityRunId: `${runId}-activity`,
          mode: 'amend',
          agent: 'builder',
          question: 'Please amend the plan',
          answer: 'Consult reply\n```json\n{"status":"success"}\n```',
          answered: true,
          amended: ['plan.md'],
          restored: ['other.md'],
          at: '2026-12-03T15:41:00Z',
        },
        {
          activityRunId: `${runId}-activity`,
          mode: 'ask',
          agent: 'builder',
          question: 'Another question',
          answer: '',
          answered: false,
          amended: [],
          restored: [],
          at: '2026-12-03T15:42:00Z',
        },
      ],
    })
    // when
    await using view = await mount(<NarrationPane {...props} />)
    // then
    for (const text of [
      'untraced',
      'turn 1',
      'Untraced thinking',
      'Plain agent prose',
      'Before JSON.',
      'After JSON.',
      'Standing constraint',
      'standing instruction',
      'developer',
      'Use the registry',
      'follow_up',
      'After this turn',
      'aborted this activity run',
      'Pending live instruction',
      'it failed',
      'Finished the retention change',
      'Please amend the plan',
      'Consult reply',
      'amended plan.md',
      'put back other.md',
      'Another question',
      'A pending question',
      'rejoining its session',
    ])
      expect(view.container.textContent).toContain(text)
    expect(
      element(view.container, '[data-language="json"]').textContent,
    ).toContain('"ok"')
    expect(
      element(view.container, '[data-language="ts"]').textContent,
    ).toContain('const partial = true')
    expect(
      element(view.container, '[data-language="js"]').textContent,
    ).toContain('const value = 7')
    // when
    await view.render(<NarrationPane {...props} activityRunStatus="success" />)
    // then
    expect(view.container.textContent).toContain('its answer')
  },
)

test(
  [
    'given a reader scrolled away from the live edge',
    'when nine new turns arrive and jump is pressed',
    'it should count missed messages and resume following at the bottom',
  ].join(', '),
  async () => {
    // given
    const runId = 'narration-follow'
    const initial = eventRow(runId, 1, {
      type: 'narration',
      payload_json: '{"turn":1,"text":"First message"}',
    })
    const props = propsFor(runId, { events: [initial] })
    await using view = await mount(<NarrationPane {...props} />)
    const scroller = element(
      view.container,
      '[data-testid="narration-scroller"]',
    )
    // happy-dom has no layout engine; this one owned element supplies the browser's scroll measurements.
    // biome-ignore lint/plugin/no-object-mutation: test-only browser I/O adapter (Ownership, not location); happy-dom cannot compute layout, so supply geometry on this owned DOM node, never globals or prototypes.
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 1000 },
      clientHeight: { configurable: true, value: 100 },
      scrollTop: { configurable: true, writable: true, value: 0 },
    })
    // when
    await act(() => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    const arrivals = Array.from({ length: 9 }, (_, index) =>
      eventRow(runId, index + 2, {
        type: 'narration',
        payload_json: JSON.stringify({
          turn: index + 2,
          text: `Message ${index + 2}`,
        }),
      }),
    )
    await view.render(
      <NarrationPane {...props} events={[initial, ...arrivals]} />,
    )
    // then
    expect(button(view.container, '9 new')).toBeTruthy()
    // when
    await click(button(view.container, '9 new'))
    await act(() => {
      scroller.dispatchEvent(new Event('scroll'))
    })
    // then
    expect(scroller.scrollTop).toBe(1000)
    expect(view.container.querySelectorAll('button')).toHaveLength(0)
  },
)

for (const scenario of [
  { runId: 'narration-empty', envelope: undefined },
  {
    runId: 'narration-malformed',
    envelope: output('narration-malformed', '{'),
  },
  {
    runId: 'narration-primitive',
    envelope: output('narration-primitive', '7'),
  },
  { runId: 'narration-null', envelope: output('narration-null', 'null') },
  {
    runId: 'narration-nonstring',
    envelope: output('narration-nonstring', '{"summary":7}'),
  },
])
  test(
    [
      `given ${scenario.runId} without readable narration or a summary`,
      'when rendering the pane',
      'it should retain the empty conversation state without crashing',
    ].join(', '),
    async () => {
      // given
      const props = propsFor(scenario.runId, { envelope: scenario.envelope })
      // when
      await using view = await mount(<NarrationPane {...props} />)
      // then
      expect(view.container.textContent).toContain(
        'nothing recorded for builder yet',
      )
    },
  )
