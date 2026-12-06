import { expect, mock, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ActivityRun, Envelope } from '@/domains/activity-runs'
import type { EventRow } from '@/domains/events'
import { AGENT_ROLES, paletteColor } from '@/lib/palette'
import {
  NO_COLORS,
  noColors,
  type TCurrentColors,
} from '../typedefs/current-colors'
import type { SessionStatus } from '../typedefs/session'
import {
  createUseCurrentColors,
  type TUseCurrentColors,
} from '../usecases/use-current-colors'
import type { TTrace } from '../usecases/use-trace'
import { createSessionTrace } from './SessionTrace'

const laneColor = (container: HTMLDivElement, name: string) =>
  [...container.querySelectorAll<HTMLSpanElement>('span[style]')].find(
    (span) => span.textContent === name,
  )?.style.color

const colouredTrace = (
  owner: string,
  recorded: string | undefined,
  announced?: string,
  running = false,
): TTrace => {
  const base = fixture(running ? 'running' : 'success')
  return {
    ...base,
    activityRuns: [
      activity('request', 'engineer', 'success', 100, 90),
      activity('prepare', 'code', 'success', 89, 85),
      {
        ...activity(owner, 'agent', running ? 'running' : 'success', 80, 20),
        owner,
      },
    ],
    agents:
      recorded === undefined
        ? []
        : [
            {
              run_id: 'run',
              agent: owner,
              coding_agent: 'pi',
              model: 'test-model',
              session_id: 'session',
              color: recorded,
              context_tokens: 0,
              context_window: 0,
              created_at: at(80),
              last_used_at: at(20),
            },
          ],
    events:
      announced === undefined
        ? []
        : [
            {
              ...taskEvent(10, owner, '', 80, 80, owner),
              type: 'agent_start',
              payload_json: JSON.stringify({ color: announced }),
            },
          ],
  }
}

for (const { name, owner, recorded, announced, current, expected, running } of [
  {
    name: 'a finished Activity with current colour @SC1',
    owner: 'build',
    recorded: 'pink',
    announced: undefined,
    current: 'lime',
    expected: 'lime',
    running: false,
  },
  {
    name: 'a running Activity with current colour @SC1',
    owner: 'build',
    recorded: undefined,
    announced: 'pink',
    current: 'lime',
    expected: 'lime',
    running: true,
  },
  {
    name: 'a Planner with current colour @SC1',
    owner: 'operator',
    recorded: 'blue',
    announced: undefined,
    current: 'orange',
    expected: 'orange',
    running: false,
  },
  {
    name: 'an Activity removed from configuration @SC2',
    owner: 'survey',
    recorded: 'violet',
    announced: undefined,
    current: undefined,
    expected: 'violet',
    running: false,
  },
  {
    name: 'a running Activity with only an announcement @SC2',
    owner: 'survey',
    recorded: undefined,
    announced: 'cyan',
    current: undefined,
    expected: 'cyan',
    running: true,
  },
  {
    name: 'a blank recorded colour with no announcement @SC2',
    owner: 'survey',
    recorded: ' ',
    announced: undefined,
    current: undefined,
    expected: AGENT_ROLES[0],
    running: false,
  },
]) {
  test(
    [
      `given ${name}`,
      'when rendering the trace',
      'it should colour the lane from current then recorded then announced then position',
    ].join(', '),
    async () => {
      // given
      const trace = colouredTrace(owner, recorded, announced, running)
      const colours: TCurrentColors = {
        activities: current === undefined ? {} : { [owner]: current },
        lanes: {},
        problem: '',
      }
      // when
      await withTrace(
        trace,
        (container) => {
          // then
          expect(laneColor(container, owner)).toBe(paletteColor(expected))
        },
        undefined,
        () => new Map([['repository:/fixture', colours]]),
      )
    },
  )
}

for (const { name, colours, code } of [
  { name: 'no lane overrides', colours: NO_COLORS, code: 'teal' },
  {
    name: 'a configured code colour',
    colours: { ...NO_COLORS, lanes: { code: 'green' } },
    code: 'green',
  },
]) {
  test(
    [
      `given ${name} @SC4`,
      'when rendering the trace',
      'it should show configured lanes or their shipped defaults',
    ].join(', '),
    async () => {
      // given
      const trace = colouredTrace('build', 'pink')
      // when
      await withTrace(
        trace,
        (container) => {
          // then
          expect(laneColor(container, 'tester')).toBe(paletteColor('amber'))
          expect(laneColor(container, 'code')).toBe(paletteColor(code))
        },
        undefined,
        () => new Map([['repository:/fixture', colours]]),
      )
    },
  )
}

for (const pending of [true, false]) {
  test(
    [
      `given ${pending ? 'a pending' : 'an unreadable'} colour answer @SC7`,
      'when rendering the trace',
      'it should retain the run and recorded colours without showing a colour problem',
    ].join(', '),
    async () => {
      // given
      const trace = colouredTrace('build', 'pink')
      const answers = pending
        ? new Map<string, TCurrentColors>()
        : new Map([
            ['repository:/fixture', noColors('colour configuration offline')],
          ])
      // when
      await withTrace(
        trace,
        (container) => {
          // then
          expect(container.textContent).toContain('a request')
          expect(laneColor(container, 'build')).toBe(paletteColor('pink'))
          expect(laneColor(container, 'tester')).toBe(paletteColor('amber'))
          expect(laneColor(container, 'code')).toBe(paletteColor('teal'))
          expect(container.textContent).not.toContain(
            'colour configuration offline',
          )
        },
        undefined,
        () => answers,
      )
    },
  )
}

test(
  [
    'given a trace using the real colour hook @SC8',
    'when twelve new trace snapshots are rendered',
    'it should request once with the session address and recolour after the answer',
  ].join(', '),
  async () => {
    // given
    const trace = colouredTrace('build', 'pink')
    const pending = Promise.withResolvers<TCurrentColors>()
    const fetchColors = mock(
      (_workspace: string, _runId: string) => pending.promise,
    )
    // when
    await withTrace(
      trace,
      async (container, render) => {
        for (const _ of Array.from({ length: 12 })) await render()
        // then
        expect(fetchColors.mock.calls).toEqual([['main', 'run']])
        expect(laneColor(container, 'build')).toBe(paletteColor('pink'))
        // when
        await act(() =>
          pending.resolve({ ...NO_COLORS, activities: { build: 'lime' } }),
        )
        // then
        expect(laneColor(container, 'build')).toBe(paletteColor('lime'))
        expect(fetchColors.mock.calls).toHaveLength(1)
      },
      undefined,
      createUseCurrentColors(fetchColors),
    )
  },
)

for (const scenario of [
  'gate',
  'task-gate',
  'error',
  'errorless',
  'steer',
  'delivery',
  'regression',
] as const) {
  test(
    [
      `given a recorded ${scenario} attempt @SC1 @SC2 @SC4 @SC5 @SC7`,
      'when rendering and selecting its timeline block',
      'it should mark failed replacements and expose the recorded checks',
    ].join(', '),
    async () => {
      // given
      const name =
        scenario === 'error' || scenario === 'steer' ? 'plan' : 'build'
      const first = {
        ...activity(
          name,
          'agent',
          scenario === 'delivery' || scenario === 'regression'
            ? 'success'
            : 'superseded',
          80,
          60,
        ),
        error: scenario === 'error' ? 'invalid PlanOutput JSON' : null,
      }
      const gate: EventRow = {
        ...taskEvent(
          5,
          scenario === 'task-gate' ? 'tasks' : 'files_non_empty',
          '',
          59,
          59,
          name,
        ),
        type: 'gate_fail',
        payload_json: JSON.stringify({
          checks: [{ ok: false, item: 'task test' }],
        }),
      }
      const events =
        scenario === 'gate' || scenario === 'task-gate'
          ? [gate]
          : scenario === 'errorless'
            ? [
                {
                  ...gate,
                  type: 'log' as const,
                  name: 'attempt_superseded',
                  payload_json: '{"was":"fail"}',
                },
              ]
            : scenario === 'delivery'
              ? [
                  {
                    ...taskEvent(6, 'task_end', 'verify-all', 59, 58, name),
                    payload_json:
                      '{"task":"verify-all","execution":"one","moment":"deliver","passed":false}',
                  },
                ]
              : []
      const trace = {
        ...fixture('success'),
        activityRuns: [
          first,
          { ...activity('later', 'agent', 'success', 40, 20), name },
        ],
        events,
        envelopes: scenario === 'regression' ? [report(name)] : [],
      }
      // when
      await withTrace(
        trace,
        (container) => {
          // then
          const failed = ['gate', 'task-gate', 'error', 'errorless'].includes(
            scenario,
          )
          expect(mark(container, name)?.textContent).toBe(
            failed
              ? '✗'
              : scenario === 'steer'
                ? '○'
                : scenario === 'regression'
                  ? '↶'
                  : '✓',
          )
          const notice = container.querySelector(
            '[data-testid="failed-attempt-notice"]',
          )
          expect(Boolean(notice)).toBe(failed)
          const title = block(container, name)?.getAttribute('title') ?? ''
          if (failed) {
            expect(mark(container, name)?.classList.contains('text-red')).toBe(
              true,
            )
            expect(title).toBe(
              `${name} — failed, replaced by a later attempt\n${name} description`,
            )
            expect(notice?.textContent).toContain(
              `${name} failed, and a later attempt replaced it`,
            )
          }
          if (scenario === 'gate' || scenario === 'task-gate')
            expect(notice?.textContent).toContain(`${gate.name}: task test`)
          if (scenario === 'error')
            expect(notice?.querySelectorAll('li')).toHaveLength(0)
          if (scenario === 'steer')
            expect(title.startsWith('plan — superseded')).toBe(true)
          if (scenario === 'delivery') {
            expect(mark(container, 'verify-all')?.textContent).toBe('✗')
            expect(
              block(container, 'verify-all')
                ?.getAttribute('title')
                ?.startsWith('verify-all — fail'),
            ).toBe(true)
          }
          if (scenario === 'regression')
            expect(
              container.querySelector('[data-testid="regression-notice"]'),
            ).not.toBeNull()
          const blocks = [
            ...container.querySelectorAll<HTMLButtonElement>(
              `button[title^="${name} —"]`,
            ),
          ]
          expect(blocks.at(-1)?.querySelector('span > span')?.textContent).toBe(
            '✓',
          )
        },
        name,
      )
    },
  )
}

const exhaustion = (
  from = 'build',
  name = 'regression_exhausted',
): EventRow => ({
  ...taskEvent(50, name, '', 30, 30, ''),
  payload_json: JSON.stringify({
    from,
    reason: `asked to return to 'plan', which has no attempts left in this run: ${reason}. Another lap over a stage that has spent its budget is a disagreement no agent is going to settle on its own.`,
  }),
})
const exhaustedTrace = (): TTrace => ({
  ...fixture('success'),
  activityRuns: [
    { ...activity('plan', 'agent', 'success', 90, 80), owner: 'planner' },
    activity('build', 'agent', 'success', 70, 40),
    {
      ...activity('resumed-plan', 'agent', 'success', 20, 10),
      name: 'plan',
      owner: 'planner',
    },
  ],
  envelopes: [
    report('build', { regress_to: { activity: 'plan', because: reason } }),
  ],
  events: [
    exhaustion(),
    {
      ...exhaustion(),
      event_id: 'later-regression',
      name: 'regression',
      started_at: at(21),
    },
  ],
})
const exhaustedBlock = (container: HTMLDivElement) =>
  container.querySelector<HTMLButtonElement>(
    'button[title*="did not run — no attempts left"]',
  )

for (const selected of [undefined, 'exhausted:e50']) {
  test(
    [
      `given a resumed historical run with selected ${selected} @SC1 @SC2 @SC3 @SC6 @SC7`,
      'when rendering and activating the exhausted entry',
      'it should retain its failed lane position and navigate without a detail conversation',
    ].join(', '),
    async () => {
      // given
      const trace = exhaustedTrace()
      // when
      await withTrace(
        trace,
        async (container) => {
          // then
          const failed = exhaustedBlock(container)
          expect(failed?.tagName).toBe('BUTTON')
          expect(failed?.textContent).toContain('✗')
          expect(failed?.textContent).toContain('plan')
          expect(failed?.parentElement?.parentElement?.textContent).toContain(
            'planner',
          )
          const plans = [
            ...container.querySelectorAll<HTMLButtonElement>(
              'button[title^="plan —"]',
            ),
          ]
          expect(Number.parseFloat(failed?.style.left ?? '')).toBeGreaterThan(
            Number.parseFloat(block(container, 'build')?.style.left ?? ''),
          )
          expect(Number.parseFloat(failed?.style.left ?? '')).toBeLessThan(
            Number.parseFloat(plans.at(-2)?.style.left ?? ''),
          )
          expect(failed?.querySelector('[title^="Duration —"]')).toBeNull()
          expect(
            block(container, 'build')?.querySelector('[title^="Duration —"]'),
          ).not.toBeNull()
          expect(failed?.querySelectorAll('span[style*="left"]')).toHaveLength(
            0,
          )
          if (selected) {
            expect(
              container.querySelector('[data-testid="exhausted-return-notice"]')
                ?.textContent,
            ).toContain(reason)
            expect(
              container.querySelector('[data-testid="regression-notice"]'),
            ).toBeNull()
            for (const text of [
              'selected detail',
              'session context',
              'decision',
              'tree warnings',
            ])
              expect(container.textContent).not.toContain(text)
          }
          await act(() => failed?.click())
          expect(window.location.hash).toBe(
            selected ? '#/run' : '#/run/exhausted%3Ae50',
          )
        },
        selected,
      )
    },
  )
}

test(
  [
    'given concurrent reviews like c739bd19 @SC1',
    'when an exhausted return follows both',
    'it should draw the failed plan after both review blocks',
  ].join(', '),
  async () => {
    // given
    const trace = {
      ...exhaustedTrace(),
      activityRuns: [
        { ...activity('plan', 'agent', 'success', 90, 80), owner: 'planner' },
        activity('outcome-review', 'agent', 'success', 70, 40),
        activity('code-review', 'agent', 'success', 65, 35),
      ],
      envelopes: [
        report('outcome-review', {
          regress_to: { activity: 'plan', because: reason },
        }),
      ],
      events: [exhaustion('outcome-review')],
    }
    // when
    await withTrace(trace, (container) => {
      // then
      const left = Number.parseFloat(
        exhaustedBlock(container)?.style.left ?? '',
      )
      for (const name of ['outcome-review', 'code-review'])
        expect(left).toBeGreaterThan(
          Number.parseFloat(block(container, name)?.style.left ?? ''),
        )
    })
  },
)

for (const [from, name] of [
  ['tasks:deliver', 'regression_exhausted'],
  ['build', 'regression_refused'],
] as const) {
  test(
    [
      `given ${from} emitting ${name} @SC8`,
      'when rendering its trace',
      'it should preserve persisted marks without an exhausted entry',
    ].join(', '),
    async () => {
      // given
      const base = exhaustedTrace()
      const snapshots = new Map<number, string>()
      // when
      for (const events of [[], [exhaustion(from, name)]])
        await withTrace({ ...base, events }, (container) => {
          // then
          expect(exhaustedBlock(container)).toBeNull()
          snapshots.set(
            events.length,
            [...container.querySelectorAll('button[title]')]
              .map((button) => button.outerHTML)
              .join(''),
          )
        })
      expect(snapshots.get(0)).toBe(snapshots.get(1))
    },
  )
}

test(
  [
    'given a mounted trace before exhaustion @SC4',
    'when one trace commit adds the event',
    'it should show the failed entry without a remount',
  ].join(', '),
  async () => {
    // given
    GlobalRegistrator.register()
    const complete = exhaustedTrace()
    let trace: TTrace = { ...complete, events: [] }
    const Component = createSessionTrace({
      useCurrentColors: () => new Map(),
      useTrace: () => trace,
      ActivityRunDetail: Detail,
      DecisionRequest: Decision,
      SessionContext: Context,
      TreeWarnings: Warnings,
      warningsIn: () => [],
      sendDecision: async () => ({ ok: false, problem: 'unused' }),
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    const render = () =>
      root.render(
        <Component
          runId="run"
          activityRunId={undefined}
          workspace={undefined}
        />,
      )
    try {
      await act(render)
      expect(exhaustedBlock(container)).toBeNull()
      // when
      trace = complete
      await act(render)
      // then
      expect(exhaustedBlock(container)?.textContent).toContain('✗')
    } finally {
      await act(() => root.unmount())
      await GlobalRegistrator.unregister()
    }
  },
)

const EngineerDetail = ({
  activityRun,
}: Readonly<{ activityRun: ActivityRun }>) => (
  <div data-testid="selected-engineer">
    {activityRun.activity_run_id} {activityRun.name}
  </div>
)

const Detail = ({ onClose }: Readonly<{ onClose: () => void }>) => (
  <button type="button" onClick={onClose}>
    selected detail
  </button>
)
test(
  [
    'given a request and the historical and current engineer actions',
    'when polling and selecting their timeline blocks',
    'it should use one time axis and pass the selected derived block to the detail',
  ].join(', '),
  async () => {
    // given
    GlobalRegistrator.register()
    const actions = [
      'approve',
      'reject',
      'answer',
      'resume',
      'steer',
      'amend',
      'end',
      'message',
    ]
    const base = fixture('fail')
    const runs = [
      activity('request', 'engineer', 'success', 100, 0),
      activity('plan', 'agent', 'success', 99.5, 70),
      activity('later', 'code', 'success', 10, 5),
    ]
    const recorded = actions.map((action, index) => ({
      ...taskEvent(
        index + 20,
        'engineer_action',
        '',
        60 - index * 5,
        60 - index * 5,
        '',
      ),
      payload_json: JSON.stringify({
        action,
        text: `words for ${action}`,
        from: 'tester',
        activity: 'plan',
      }),
    }))
    let polled = {
      ...base,
      activityRuns: runs,
      events: [] as readonly EventRow[],
    }
    const Trace = createSessionTrace({
      useCurrentColors: () => new Map(),
      useTrace: () => polled,
      ActivityRunDetail: EngineerDetail,
      DecisionRequest: Decision,
      SessionContext: Context,
      TreeWarnings: Warnings,
      warningsIn: () => [],
      sendDecision: async () => ({ ok: false, problem: 'unused' }),
    })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const render = (selected?: string) =>
      act(() =>
        root.render(
          <Trace runId="run" activityRunId={selected} workspace={undefined} />,
        ),
      )
    try {
      await render()
      const request = block(container, 'request')
      const plan = block(container, 'plan')
      expect(Number.parseFloat(request?.style.width ?? '')).toBeLessThanOrEqual(
        3.5,
      )
      expect(Number.parseFloat(plan?.style.left ?? '')).toBeLessThanOrEqual(
        Number.parseFloat(request?.style.left ?? '') +
          Number.parseFloat(request?.style.width ?? '') +
          1,
      )
      // when
      polled = {
        ...polled,
        events: [
          ...recorded,
          { ...recorded[0], event_id: 'live', name: 'inbox_steer' } as EventRow,
          {
            ...recorded[0],
            event_id: 'note',
            name: 'developer_note',
          } as EventRow,
        ],
      }
      await render()
      // then
      for (const action of actions) {
        const button = block(container, action)
        expect(button).toBeDefined()
        expect(button?.title.startsWith(`${action} — success`)).toBe(true)
        expect(mark(container, action)?.textContent).toBe(
          action === 'reject' ? '↶' : '✓',
        )
        if (action === 'reject')
          expect(button?.title).toContain(
            'rejected the work and sent plan back',
          )
        expect(button?.parentElement).toBe(request?.parentElement)
        expect(
          Number.parseFloat(button?.style.width ?? ''),
        ).toBeLessThanOrEqual(3.5)
        expect(
          Number.parseFloat(button?.style.left ?? ''),
        ).toBeGreaterThanOrEqual(Number.parseFloat(plan?.style.left ?? ''))
        expect(Number.parseFloat(button?.style.left ?? '')).toBeLessThanOrEqual(
          Number.parseFloat(block(container, 'later')?.style.left ?? ''),
        )
      }
      expect(request?.parentElement?.querySelectorAll('button')).toHaveLength(
        actions.length + 1,
      )
      await act(() => block(container, 'answer')?.click())
      expect(window.location.hash).toContain('engineer%3Ae22')
      await render('engineer:e22')
      expect(
        container.querySelector('[data-testid="selected-engineer"]')
          ?.textContent,
      ).toBe('engineer:e22 answer')
      await render('request')
      expect(
        container.querySelector('[data-testid="selected-engineer"]')
          ?.textContent,
      ).toBe('request request')
    } finally {
      await act(() => root.unmount())
      container.remove()
      await GlobalRegistrator.unregister()
    }
  },
)

const timelineActivity = (name: string, start: number, end: number) => ({
  ...activity(
    name,
    'agent',
    'success',
    (9.5 - start) * 3600,
    (9.5 - end) * 3600,
  ),
  owner: name,
})
const gapTrace = (): TTrace => {
  const base = fixture('success')
  return {
    ...base,
    session: base.session
      ? { ...base.session, started_at: at(9.5 * 3600), ended_at: at(0) }
      : undefined,
    activityRuns: [
      timelineActivity('early', 0, 5),
      timelineActivity('resumed', 8, 9.5),
    ],
    events: [],
  }
}
const headings = (container: HTMLDivElement) => [
  ...container.querySelectorAll<HTMLSpanElement>(
    '[data-testid="timeline-heading"]',
  ),
]
const headingLeft = (container: HTMLDivElement, label: string) =>
  Number.parseFloat(
    headings(container).find((heading) => heading.textContent === label)?.style
      .left ?? '',
  )
const blockLeft = (container: HTMLDivElement, name: string) =>
  Number.parseFloat(block(container, name)?.style.left ?? '')

for (const normalise of [false, true]) {
  test(
    [
      `given a gap run ${normalise ? 'with floor normalisation' : 'without normalisation'} @SC1 @SC2 @SC3 @SC4 @SC5`,
      'when drawing headings and blocks',
      'it should compress idle columns on one exact scale',
    ].join(', '),
    async () => {
      // given
      const base = gapTrace()
      const trace = {
        ...base,
        activityRuns: [
          ...base.activityRuns,
          ...(normalise
            ? [
                timelineActivity('fraction', 8 + 1 / 6, 9),
                timelineActivity('last', 9.5, 9.5),
              ]
            : []),
        ],
      }

      // when
      await withTrace(trace, (container) => {
        // then
        expect(
          headings(container).map((heading) => heading.textContent),
        ).toEqual(['0s', '1h', '2h', '3h', '4h', '...8h', '9h'])
        expect(
          headingLeft(container, '...8h') - headingLeft(container, '4h'),
        ).toBeCloseTo(
          headingLeft(container, '4h') - headingLeft(container, '3h'),
          3,
        )
        expect(blockLeft(container, 'resumed')).toBe(
          headingLeft(container, '...8h'),
        )
        expect(blockLeft(container, 'resumed')).toBeLessThan(
          headingLeft(container, '9h'),
        )
        expect(blockLeft(container, 'early')).toBeGreaterThanOrEqual(
          headingLeft(container, '0s'),
        )
        if (normalise) {
          expect(headingLeft(container, '9h')).toBeLessThan(91.9)
          expect(blockLeft(container, 'fraction')).toBeGreaterThan(
            headingLeft(container, '...8h'),
          )
          expect(blockLeft(container, 'fraction')).toBeLessThan(
            headingLeft(container, '9h'),
          )
          expect(
            blockLeft(container, 'last') +
              Number.parseFloat(block(container, 'last')?.style.width ?? ''),
          ).toBeLessThanOrEqual(100)
        } else {
          expect(headingLeft(container, '...8h')).toBeCloseTo(76.615, 3)
        }
      })
    },
  )
}

test(
  [
    'given work at eight hours ten minutes @SC3 @SC5',
    'when clicking its compressed block',
    'it should retain its position and open its detail',
  ].join(', '),
  async () => {
    // given
    const base = gapTrace()
    const trace = {
      ...base,
      activityRuns: [
        ...base.activityRuns,
        timelineActivity('fraction', 8 + 1 / 6, 9.5),
      ],
    }

    // when
    await withTrace(trace, async (container) => {
      await act(() => block(container, 'fraction')?.click())

      // then
      expect(blockLeft(container, 'fraction')).toBeGreaterThan(
        headingLeft(container, '...8h'),
      )
      expect(blockLeft(container, 'fraction')).toBeLessThan(
        headingLeft(container, '9h'),
      )
      expect(window.location.hash).toContain('fraction')
    })
  },
)

test(
  [
    'given an engineer action during the wait @SC1 @SC5',
    'when drawing the compressed timeline',
    'it should keep its hour and draw the action under it',
  ].join(', '),
  async () => {
    // given
    const base = gapTrace()
    const secondsAgo = (9.5 - 6 - 1 / 3) * 3600
    const trace = {
      ...base,
      events: [
        {
          ...taskEvent(20, 'engineer_action', '', secondsAgo, secondsAgo, ''),
          payload_json: JSON.stringify({
            action: 'message',
            text: 'continue',
            from: 'tester',
          }),
        },
      ],
    }

    // when
    await withTrace(trace, (container) => {
      // then
      expect(headings(container).map((heading) => heading.textContent)).toEqual(
        ['0s', '1h', '2h', '3h', '4h', '...6h', '...8h', '9h'],
      )
      expect(blockLeft(container, 'message')).toBeGreaterThanOrEqual(
        headingLeft(container, '...6h'),
      )
      expect(blockLeft(container, 'message')).toBeLessThan(
        headingLeft(container, '...8h'),
      )
    })
  },
)

for (const { name, start, end, span, expected } of [
  {
    name: 'continuous work @SC1 @SC2',
    start: 0,
    end: 4.5,
    span: 4.5,
    expected: ['0s', '1h', '2h', '3h', '4h'],
  },
  {
    name: 'a long activity @SC5',
    start: 1.5,
    end: 4.5,
    span: 5,
    expected: ['...1h', '2h', '3h', '4h'],
  },
  {
    name: 'leading idle hours @SC2',
    start: 2 + 1 / 6,
    end: 4.5,
    span: 4.5,
    expected: ['...2h', '3h', '4h'],
  },
  {
    name: 'trailing idle hours @SC1',
    start: 0,
    end: 2 / 3,
    span: 5,
    expected: ['0s'],
  },
]) {
  test(
    [
      `given ${name}`,
      'when rendering a timeline without a request row',
      'it should retain exactly the occupied columns and one unbroken item',
    ].join(', '),
    async () => {
      // given
      const base = gapTrace()
      const trace = {
        ...base,
        session: base.session
          ? {
              ...base.session,
              status: name.startsWith('trailing')
                ? ('running' as const)
                : ('success' as const),
              started_at: at(span * 3600),
              ended_at: at(0),
            }
          : undefined,
        activityRuns: [
          {
            ...timelineActivity('work', start, end),
            started_at: at((span - start) * 3600),
            ended_at: at((span - end) * 3600),
          },
        ],
      }

      // when
      await withTrace(trace, (container) => {
        // then
        expect(
          headings(container).map((heading) => heading.textContent),
        ).toEqual(expected)
        expect(
          container.querySelectorAll('button[title^="work —"]'),
        ).toHaveLength(1)
        expect(blockLeft(container, 'work')).toBeGreaterThanOrEqual(
          Number.parseFloat(headings(container)[0]?.style.left ?? ''),
        )
        if (name.startsWith('leading')) {
          expect(headings(container)[0]?.style.left).toBe('0%')
          expect(
            headings(container)[0]?.classList.contains('translate-x-0'),
          ).toBe(true)
        }
      })
    },
  )
}

const Decision = () => <div>decision</div>
const Context = () => <div>session context</div>
const Warnings = () => <div>tree warnings</div>
const NOW = Date.parse('2026-11-26T00:02:00Z')
const at = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()
const activity = (
  name: string,
  kind: ActivityRun['kind'],
  status: ActivityRun['status'],
  start: number,
  end: number,
): ActivityRun => ({
  activity_run_id: name,
  run_id: 'run',
  seq: 1,
  name,
  kind,
  owner: kind === 'agent' ? 'builder' : 'pi-crust',
  description: `${name} description`,
  status,
  error: '',
  started_at: at(start),
  ended_at: at(end),
})
const taskEvent = (
  rowid: number,
  name: string,
  task: string,
  start: number,
  end: number,
  owner: string,
): EventRow => ({
  rowid,
  event_id: `e${rowid}`,
  run_id: 'run',
  activity_run_id: owner,
  parent_id: '',
  type: 'log',
  name,
  payload_json: JSON.stringify({
    task,
    execution: task,
    moment: 'change',
    passed: false,
  }),
  tokens: 0,
  started_at: at(start),
  ended_at: at(end),
})
const fixture = (status: SessionStatus = 'running'): TTrace => ({
  importedFrom: '',
  importedBy: [],
  session: {
    run_id: 'run',
    lifecycle: 'build',
    request: 'a request',
    status,
    engineer: 'tester',
    started_at: at(100),
    ended_at: at(0),
    total_tokens: 100,
    total_cost: 0.1,
    archived: 0,
    workspace_root: '/fixture',
    repository_root: '/fixture',
    branch: 'work',
    name: 'fixture',
    workspace: 'main',
  },
  activityRuns: [
    activity('request', 'engineer', 'success', 100, 90),
    activity('prepare', 'code', 'success', 89, 85),
    activity('retry', 'agent', 'fail', 40, 25),
    activity('build', 'agent', 'running', 25, 0),
  ],
  events: [
    taskEvent(1, 'task_start', 'test', 27, 26, 'retry'),
    taskEvent(2, 'task_end', 'test', 27, 26, 'retry'),
    taskEvent(3, 'task_start', 'lint', 3, 0, 'build'),
  ],
  agents: [],
  usage: { read: 0, written: 0 },
  handoffDir: undefined,
  envelopes: [],
  gates: [],
  nowMs: NOW,
  loaded: true,
  error: undefined,
})

const withTrace = async (
  trace: TTrace,
  check: (
    container: HTMLDivElement,
    render: () => Promise<void>,
  ) => Promise<void> | void,
  selected?: string,
  useCurrentColors: TUseCurrentColors = () => new Map(),
) => {
  GlobalRegistrator.register()
  const Component = createSessionTrace({
    useCurrentColors,
    useTrace: () => ({ ...trace }),
    ActivityRunDetail: Detail,
    DecisionRequest: Decision,
    SessionContext: Context,
    TreeWarnings: Warnings,
    warningsIn: () => [],
    sendDecision: async () => ({
      ok: false,
      problem: 'not used by this fixture',
    }),
  })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(() =>
      root.render(
        <Component
          runId="run"
          activityRunId={selected}
          workspace={undefined}
        />,
      ),
    )
    await check(container, async () => {
      await act(() =>
        root.render(
          <Component
            runId="run"
            activityRunId={selected}
            workspace={undefined}
          />,
        ),
      )
    })
  } finally {
    await act(() => root.unmount())
    container.remove()
    await GlobalRegistrator.unregister()
  }
}
for (const location of ['…/fixture', undefined]) {
  test(
    [
      `given a trace with repository location ${location}`,
      'when rendering its header',
      'it should use only the safe display tooltip',
    ].join(', '),
    async () => {
      // given
      const trace = fixture()
      const input = {
        ...trace,
        session: trace.session
          ? { ...trace.session, repository_location: location }
          : undefined,
      }
      // when
      await withTrace(input, (container) => {
        // then
        expect(
          container
            .querySelector('[data-testid=session-repository]')
            ?.getAttribute('title'),
        ).toBe(location ?? 'repository not recorded')
      })
    },
  )
}

const report = (
  id = 'build',
  payload: unknown = {
    regress_to: { activity: 'plan', because: 'missing tests' },
  },
  output_type = 'BuildOutput',
): Envelope => ({
  envelope_id: id,
  run_id: 'run',
  activity_run_id: id,
  agent: 'builder',
  output_type,
  payload_json: JSON.stringify(payload),
  valid: 1,
  created_at: at(20),
})
const block = (container: HTMLDivElement, name: string) =>
  container.querySelector<HTMLButtonElement>(`button[title^="${name} —"]`)
const mark = (container: HTMLDivElement, name: string) =>
  block(container, name)?.querySelector('span > span')
const noticeText = (container: HTMLDivElement) =>
  container.querySelector('[data-testid="regression-notice"]')?.textContent ??
  ''
const finding = `the manifest omits a caller ${'x'.repeat(600)}\nand a second line`
const reason = `the plan omits the migration ${'y'.repeat(600)}\nand a second line`

for (const { name, status, payload, kind, glyph } of [
  {
    name: 'rejecting review',
    status: 'success',
    payload: { approved: false, blocking: [finding] },
    kind: 'ReviewOutput',
    glyph: '↶',
  },
  {
    name: 'returning build',
    status: 'success',
    payload: { regress_to: { activity: 'plan', because: reason } },
    kind: 'BuildOutput',
    glyph: '↶',
  },
  {
    name: 'failed returning build',
    status: 'fail',
    payload: { regress_to: { activity: 'plan', because: reason } },
    kind: 'BuildOutput',
    glyph: '✗',
  },
] as const) {
  test(
    [
      `given a ${name}`,
      'when rendering its selected trace block',
      'it should replace only a successful choice and show its explanation',
    ].join(', '),
    async () => {
      // given
      const trace = {
        ...fixture(),
        activityRuns: [activity('build', 'agent', status, 80, 60)],
        events: [],
        envelopes: [report('build', payload, kind)],
      }
      // when
      await withTrace(
        trace,
        (container) => {
          // then
          expect(mark(container, 'build')?.textContent).toBe(glyph)
          expect(
            mark(container, 'build')?.classList.contains(
              status === 'success' ? 'text-warn' : 'text-red',
            ),
          ).toBe(true)
          if (status === 'success') {
            expect(block(container, 'build')?.textContent).not.toContain('✓')
            expect(block(container, 'build')?.textContent).not.toContain('✗')
            expect(block(container, 'build')?.title).toBe(
              kind === 'ReviewOutput'
                ? 'build — chose to send the run back: did not approve\nbuild description'
                : 'build — chose to send the run back to plan\nbuild description',
            )
            expect(noticeText(container)).toContain(
              kind === 'ReviewOutput' ? finding : reason,
            )
            expect(noticeText(container)).toContain(
              kind === 'ReviewOutput'
                ? 'no revising run answered this review'
                : 'build asked to return to plan',
            )
          } else
            expect(
              container.querySelector('[data-testid="regression-notice"]'),
            ).toBeNull()
        },
        'build',
      )
    },
  )
}

test(
  [
    'given approving and rejecting reviews followed by revise-plan',
    'when selecting the rejecting review',
    'it should show only its own complete findings and the revision',
  ].join(', '),
  async () => {
    // given
    const trace = {
      ...fixture(),
      events: [],
      activityRuns: [
        activity('approve', 'agent', 'success', 90, 70),
        activity('reject', 'agent', 'success', 89, 69),
        activity('revise-plan', 'agent', 'success', 60, 40),
      ],
      envelopes: [
        report('approve', { approved: true }, 'ReviewOutput'),
        report(
          'reject',
          {
            approved: false,
            blocking: [finding, 'the rollback step is unspecified'],
          },
          'ReviewOutput',
        ),
      ],
    }
    // when
    await withTrace(
      trace,
      (container) => {
        // then
        expect(mark(container, 'approve')?.textContent).toBe('✓')
        expect(mark(container, 'reject')?.textContent).toBe('↶')
        expect(noticeText(container)).toContain('reject did not approve')
        expect(
          [
            ...container.querySelectorAll(
              '[data-testid="regression-notice"] li',
            ),
          ].map((li) => li.textContent),
        ).toEqual([finding, 'the rollback step is unspecified'])
        expect(noticeText(container)).toContain('revise-plan redid the work')
        expect(mark(container, 'revise-plan')?.textContent).toBe('✓')
      },
      'reject',
    )
  },
)

test(
  [
    'given two rejecting reviews with different findings',
    'when selecting the first',
    'it should show only that review findings',
  ].join(', '),
  async () => {
    // given
    const trace = {
      ...fixture(),
      events: [],
      activityRuns: [
        activity('first', 'agent', 'success', 90, 70),
        activity('second', 'agent', 'success', 89, 69),
        activity('revise', 'agent', 'success', 60, 40),
      ],
      envelopes: [
        report(
          'first',
          { approved: false, blocking: [finding] },
          'ReviewOutput',
        ),
        report(
          'second',
          { approved: false, blocking: ['other review only'] },
          'ReviewOutput',
        ),
      ],
    }
    // when
    await withTrace(
      trace,
      (container) => {
        // then
        expect(noticeText(container)).toContain(finding)
        expect(noticeText(container)).not.toContain('other review only')
        expect(noticeText(container)).toContain('revise redid the work')
      },
      'first',
    )
  },
)

for (const eventName of [
  undefined,
  'regression_exhausted',
  'regression_refused',
]) {
  test(
    [
      `given a recorded return and ${eventName ?? 'no events'}`,
      'when rendering the trace',
      'it should mark the choice regardless of the outcome',
    ].join(', '),
    async () => {
      // given
      const trace = {
        ...fixture(),
        activityRuns: [activity('build', 'agent', 'success', 80, 60)],
        envelopes: [report()],
        events: eventName ? [taskEvent(10, eventName, '', 20, 20, '')] : [],
      }
      // when
      await withTrace(
        trace,
        (container) => {
          // then
          expect(mark(container, 'build')?.textContent).toBe('↶')
          expect(noticeText(container)).toContain('missing tests')
        },
        'build',
      )
    },
  )
}

test(
  [
    'given identical reports with or without event attribution',
    'when rendering their traces',
    'it should show identical marks titles and explanations',
  ].join(', '),
  async () => {
    // given
    const base = {
      ...fixture(),
      activityRuns: [activity('build', 'agent', 'success', 80, 60)],
      envelopes: [report()],
    }
    const snapshots = new Map<string, unknown>()
    // when
    for (const id of ['build', ''])
      await withTrace(
        { ...base, events: [taskEvent(10, 'regression', '', 20, 20, id)] },
        (container) => {
          snapshots.set(id, [
            mark(container, 'build')?.outerHTML,
            block(container, 'build')?.title,
            noticeText(container),
          ])
        },
        'build',
      )
    // then
    expect(snapshots.get('build')).toEqual(snapshots.get(''))
  },
)

test(
  [
    'given a rejected review that also named plan',
    'when selecting that review',
    'it should show one mark with both explanations',
  ].join(', '),
  async () => {
    // given
    const trace = {
      ...fixture(),
      events: [],
      activityRuns: [activity('review', 'agent', 'success', 80, 60)],
      envelopes: [
        report(
          'review',
          {
            approved: false,
            blocking: [finding],
            regress_to: { activity: 'plan', because: reason },
          },
          'ReviewOutput',
        ),
      ],
    }
    // when
    await withTrace(
      trace,
      (container) => {
        // then
        expect(
          block(container, 'review')?.textContent?.match(/↶/g),
        ).toHaveLength(1)
        expect(noticeText(container)).toContain(finding)
        expect(noticeText(container)).toContain(
          'review asked to return to plan',
        )
        expect(noticeText(container)).toContain(reason)
        expect(
          container.querySelectorAll('[data-testid="regression-notice"]'),
        ).toHaveLength(1)
      },
      'review',
    )
  },
)

for (const selected of [undefined, 'plan']) {
  test(
    [
      `given a marked report with selected ${selected}`,
      'when the marked Activity is not selected',
      'it should retain its mark without a notice',
    ].join(', '),
    async () => {
      // given
      const trace = {
        ...fixture(),
        events: [],
        envelopes: [report()],
        activityRuns: [
          activity('build', 'agent', 'success', 80, 60),
          activity('plan', 'agent', 'success', 50, 30),
        ],
      }
      // when
      await withTrace(
        trace,
        (container) => {
          // then
          expect(mark(container, 'build')?.textContent).toBe('↶')
          expect(
            container.querySelector('[data-testid="regression-notice"]'),
          ).toBeNull()
        },
        selected,
      )
    },
  )
}

test(
  [
    'given a mounted trace before a regression',
    'when one trace commit adds the report and started destination',
    'it should update the mark without remounting and never show the new row alone',
  ].join(', '),
  async () => {
    // given
    GlobalRegistrator.register()
    let trace: TTrace = {
      ...fixture(),
      activityRuns: [activity('build', 'agent', 'success', 80, 60)],
      events: [],
    }
    const Component = createSessionTrace({
      useCurrentColors: () => new Map(),
      useTrace: () => trace,
      ActivityRunDetail: Detail,
      DecisionRequest: Decision,
      SessionContext: Context,
      TreeWarnings: Warnings,
      warningsIn: () => [],
      sendDecision: async () => ({ ok: true, data: {} }),
    })
    const container = document.createElement('div')
    const root = createRoot(container)
    const render = () =>
      act(() =>
        root.render(
          <Component
            runId="run"
            workspace={undefined}
            activityRunId={undefined}
          />,
        ),
      )
    try {
      await render()
      expect(
        container.querySelector('button[title^="build —"]')?.textContent,
      ).toContain('✓')
      // when
      trace = {
        ...trace,
        envelopes: [report()],
        activityRuns: [
          ...trace.activityRuns,
          activity('plan', 'agent', 'running', 10, 0),
        ],
      }
      await render()
      // then
      expect(
        container
          .querySelector('button[title^="build —"]')
          ?.querySelector('span > span')?.textContent,
      ).toBe('↶')
      expect(
        container.querySelector('button[title^="plan — running"]'),
      ).not.toBeNull()
    } finally {
      await act(() => root.unmount())
      await GlobalRegistrator.unregister()
    }
  },
)

const codeButtons = (container: HTMLDivElement) => {
  const label = [...container.querySelectorAll('span')].find(
    (span) => span.textContent === 'code',
  )
  const row = label?.parentElement?.parentElement
  expect(row).toBeDefined()
  return [...(row?.querySelectorAll('button') ?? [])]
}

for (const status of ['running', 'success'] as const) {
  test(
    [
      `given repository task events in a ${status} session`,
      'when displaying the code row',
      'it should retain import and failed tasks and show only live tasks as running',
    ].join(', '),
    async () => {
      // given
      const trace = fixture(status)
      // when
      await withTrace(trace, async (container) => {
        const buttons = codeButtons(container)
        // then
        expect(
          buttons.some((button) =>
            button.title.startsWith('prepare — success'),
          ),
        ).toBe(true)
        expect(
          buttons.some((button) => button.title.startsWith('test — fail')),
        ).toBe(true)
        expect(
          buttons.some((button) => button.title.startsWith('lint — running')),
        ).toBe(status === 'running')
        const failed = buttons.find((button) =>
          button.title.startsWith('test — fail'),
        )
        expect(failed?.textContent).toContain('1.0s')
        // when
        await act(() => failed?.click())
        // then
        expect(location.hash.endsWith('/retry')).toBe(true)
      })
    },
  )
}

test(
  [
    'given a trace with no task executions',
    'when displaying the code row',
    'it should show only the existing prepare block',
  ].join(', '),
  async () => {
    // given
    const trace = { ...fixture(), events: [] }
    // when
    await withTrace(trace, (container) => {
      // then
      expect(codeButtons(container).map((button) => button.title)).toEqual([
        'prepare — success\nprepare description',
      ])
    })
  },
)

test(
  [
    'given a task whose Activity Run is not in the trace',
    'when clicking its code block',
    'it should not navigate',
  ].join(', '),
  async () => {
    // given
    const trace = fixture()
    const orphan = {
      ...trace,
      events: trace.events.map((event) => ({
        ...event,
        activity_run_id: 'unknown',
      })),
    }
    // when
    await withTrace(orphan, async (container) => {
      const hash = location.hash
      await act(() =>
        codeButtons(container)
          .find((button) => button.title.startsWith('test — fail'))
          ?.click(),
      )
      // then
      expect(location.hash).toBe(hash)
    })
  },
)

test(
  [
    'given a selected Activity Run and its task',
    'when clicking the same task',
    'it should clear the Activity Run selection',
  ].join(', '),
  async () => {
    // given
    const trace = fixture()
    // when
    await withTrace(
      trace,
      async (container) => {
        expect(container.textContent).toContain('selected detail')
        await act(() =>
          [...container.querySelectorAll('button')]
            .find((button) => button.textContent === 'selected detail')
            ?.click(),
        )
        expect(location.hash.endsWith('/retry')).toBe(false)
        await act(() =>
          codeButtons(container)
            .find((button) => button.title.startsWith('test — fail'))
            ?.click(),
        )
        // then
        expect(location.hash.endsWith('/retry')).toBe(false)
      },
      'retry',
    )
  },
)

test(
  [
    'given agent metadata, tool spans and a queued Activity Run',
    'when rendering and selecting the queued block',
    'it should show context and model metadata and navigate to that Activity Run',
  ].join(', '),
  async () => {
    // given
    const base = fixture()
    const trace: TTrace = {
      ...base,
      activityRuns: [
        ...base.activityRuns,
        {
          ...activity('queued', 'agent', 'queued', 0, 0),
          started_at: '',
          ended_at: '',
        },
      ],
      agents: [
        {
          run_id: 'run',
          agent: 'builder',
          coding_agent: 'pi',
          model: 'anthropic/claude-sonnet-4-6',
          session_id: 'session',
          color: 'blue',
          context_tokens: 1000,
          context_window: 200000,
          created_at: at(40),
          last_used_at: at(1),
        },
      ],
      events: [
        ...base.events,
        {
          ...taskEvent(4, 'builder', 'unused', 40, 39, 'build'),
          type: 'agent_start',
          payload_json: JSON.stringify({
            model: 'anthropic/claude-sonnet-4-6',
            color: 'blue',
          }),
        },
        {
          ...taskEvent(5, 'builder', 'unused', 39, 38, 'build'),
          type: 'agent_start',
          payload_json: '{}',
        },
        {
          ...taskEvent(6, 'read', 'unused', 20, 19, 'build'),
          type: 'tool_call',
          payload_json: '{"ok":true}',
        },
      ],
    }
    // when
    await withTrace(trace, async (container) => {
      // then
      expect(container.textContent).toContain('Context')
      expect(container.textContent).toContain('queued')
      // when
      await act(() =>
        container
          .querySelector<HTMLButtonElement>('button[title="queued — queued"]')
          ?.click(),
      )
      // then
      expect(location.hash.endsWith('/queued')).toBe(true)
    })
  },
)

test(
  [
    'given a run with a developer note and branch history',
    'when displaying the standalone trace',
    'it should preserve the note and links to both related runs',
  ].join(', '),
  async () => {
    // given
    const base = fixture()
    const trace: TTrace = {
      ...base,
      events: [
        ...base.events,
        {
          ...taskEvent(4, 'developer_note', '', 60, 60, ''),
          payload_json: JSON.stringify({
            note: 'keep task details',
            from: 'operator',
          }),
        },
        {
          ...taskEvent(5, 'branched_from', '', 59, 59, ''),
          payload_json: JSON.stringify({
            from_run_id: 'original',
            activity: 'build',
          }),
        },
        {
          ...taskEvent(6, 'branch build', '', 58, 58, ''),
          type: 'steer',
          payload_json: JSON.stringify({
            target: 'branch',
            branch_run_id: 'follow-up',
            activity: 'build',
          }),
        },
      ],
    }
    // when
    await withTrace(trace, (container) => {
      // then
      expect(container.textContent).toContain('operator')
      expect(container.textContent).toContain('keep task details')
      expect(container.textContent).toContain('branched from')
      expect(container.textContent).toContain('branched to')
      expect(
        [...container.querySelectorAll('a')].map((link) => link.textContent),
      ).toEqual(['original', 'follow-up'])
      expect(container.textContent).toContain('tree warnings')
    })
  },
)

for (const state of ['empty', 'loading', 'error'] as const) {
  test(
    [
      `given an ${state} trace`,
      'when rendering the chart',
      'it should display the corresponding state',
    ].join(', '),
    async () => {
      // given
      const trace: TTrace = {
        ...fixture(),
        session: undefined,
        activityRuns: [],
        events: [],
        loaded: state === 'empty',
        error: state === 'error' ? 'offline' : undefined,
      }
      // when
      await withTrace(trace, (container) => {
        // then
        expect(container.textContent).toContain(
          state === 'empty'
            ? 'no activityRuns'
            : state === 'loading'
              ? 'loading trace'
              : 'offline',
        )
      })
    },
  )
}

test(
  [
    'given a run imported from and by other runs',
    'when its overview is rendered',
    'it should link both directions',
  ].join(', '),
  async () => {
    // given
    const trace = {
      ...fixture(),
      importedFrom: 'deadbeef',
      importedBy: ['cafebabe'],
    }
    // when
    await withTrace(trace, (container) => {
      // then
      expect(container.textContent).toContain('imported from')
      expect(container.textContent).toContain('imported by')
      const links = Array.from(container.querySelectorAll('a'))
      expect(
        links.find((link) => link.textContent === 'deadbeef')?.href,
      ).toContain('deadbeef')
      expect(
        links.find((link) => link.textContent === 'cafebabe')?.href,
      ).toContain('cafebabe')
    })
  },
)
