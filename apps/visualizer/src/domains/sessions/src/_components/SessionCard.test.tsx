import { expect, type Mock, mock, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import type { EventRow } from '@/domains/events'
import { AGENT_ROLES, paletteColor } from '@/lib/palette'
import type { SessionSummary } from '../typedefs/session'
import { createSessionCard } from './SessionCard'

for (const { name, currentColors, owner, expected } of [
  {
    name: 'current over recorded',
    currentColors: { agent0: 'lime' },
    owner: 'agent0',
    expected: 'rgb(var(--lime-rgb))',
  },
  {
    name: 'recorded without current',
    currentColors: {},
    owner: 'agent0',
    expected: 'rgb(0 170 255)',
  },
  {
    name: 'position without either',
    currentColors: {},
    owner: 'agent1',
    expected: paletteColor(AGENT_ROLES[1]),
  },
] as const) {
  test(
    [
      `given a finished card with ${name} @SC3`,
      'when rendering its Activity row',
      'it should show the first available colour',
    ].join(', '),
    async () => {
      // given
      const session = { ...fixture(), status: 'success' as const }
      // when
      await withCard(
        session,
        [],
        false,
        (container) => {
          // then
          const label = [
            ...container.querySelectorAll<HTMLSpanElement>('span[title]'),
          ].find((span) => span.textContent === owner)
          expect(label?.style.color).toBe(expected)
        },
        currentColors,
      )
    },
  )
}

const Dots: Parameters<typeof createSessionCard>[0]['ActivityRunDots'] = ({
  activityRuns,
  regressions,
  failedAttempts,
  failedTasks,
}) => (
  <span>
    {activityRuns.length} activities
    {[...failedAttempts].map((id) => (
      <span key={id} data-testid={`failed-attempt-${id}`} />
    ))}
    {failedTasks.map((task) => (
      <span
        key={task.activity_run_id}
        data-testid={`failed-task-${task.activity_run_id}`}
      />
    ))}
    {[...regressions].map(([id, regression]) => (
      <span key={id} data-testid={`regression-${id}`}>
        {regression.rejected ? 'rejected' : regression.to}
      </span>
    ))}
  </span>
)

test(
  [
    'given summary choices for a review and a build',
    'when rendering the card',
    'it should pass both choices to the dots',
  ].join(', '),
  async () => {
    // given
    const session = {
      ...fixture(),
      regressions: {
        a0: { rejected: true, to: '' },
        a1: { rejected: false, to: 'plan' },
      },
    }
    // when
    await withCard(session, [], false, (container) => {
      // then
      expect(
        container.querySelector('[data-testid="regression-a0"]')?.textContent,
      ).toBe('rejected')
      expect(
        container.querySelector('[data-testid="regression-a1"]')?.textContent,
      ).toBe('plan')
    })
  },
)

test(
  [
    'given card events alongside an empty summary choice record',
    'when rendering the card',
    'it should pass exactly the summary choices to the dots',
  ].join(', '),
  async () => {
    // given
    const events = [
      event('regression', 0, {
        type: 'log',
        name: 'regression',
        payload_json: '{"to":"plan","because":"tests"}',
      }),
    ]
    // when
    await withCard(fixture(), events, false, (container) => {
      // then
      expect(
        container.querySelectorAll('[data-testid^="regression-"]'),
      ).toHaveLength(0)
    })
  },
)

test(
  [
    'given two persisted runs and an exhausted return @SC1',
    'when rendering the session card',
    'it should pass three marks without adding per-agent timeline rows',
  ].join(', '),
  async () => {
    // given
    const base = fixture()
    const session = { ...base, activityRuns: base.activityRuns.slice(0, 2) }
    const snapshots = new Map<string, string>()
    // when
    await withCard(session, [], false, (container) => {
      snapshots.set('persisted', container.innerHTML)
    })
    await withCard(
      {
        ...session,
        exhaustedReturns: [
          {
            activity_run_id: 'exhausted:e',
            run_id: 'run',
            name: 'plan',
            kind: 'agent',
            owner: 'new-owner',
            seq: null,
            description: 'did not run — no attempts left',
            status: 'fail',
            error: null,
            started_at: at(1),
            ended_at: null,
          },
        ],
      },
      [],
      false,
      (container) => {
        // then
        expect(container.textContent).toContain('3 activities')
        expect(container.textContent).not.toContain('new-owner')
        expect(
          container.innerHTML.replace('3 activities', '2 activities'),
        ).toBe(snapshots.get('persisted') ?? '')
      },
    )
  },
)

for (const summaryHasFailures of [true, false]) {
  test(
    [
      `given ${summaryHasFailures ? 'summary failures' : 'only card event failures'} @SC1 @SC2 @SC3 @SC7`,
      'when rendering the card',
      'it should pass only summary failure marks',
    ].join(', '),
    async () => {
      // given
      const base = fixture()
      const session = {
        ...base,
        failedAttempts: summaryHasFailures ? ['a0'] : [],
        failedTasks: summaryHasFailures
          ? [
              {
                ...(base
                  .activityRuns[0] as SessionSummary['activityRuns'][number]),
                activity_run_id: 'task:one',
              },
            ]
          : [],
      }
      const events = [
        event('gate', 0, { type: 'gate_fail', name: 'tasks' }),
        event('task', 0, {
          type: 'log',
          name: 'task_end',
          payload_json: '{"task":"test","execution":"one","passed":false}',
        }),
      ]
      // when
      await withCard(session, events, false, (container) => {
        // then
        expect(
          container.querySelectorAll('[data-testid^="failed-attempt-"]'),
        ).toHaveLength(summaryHasFailures ? 1 : 0)
        expect(
          container.querySelectorAll('[data-testid^="failed-task-"]'),
        ).toHaveLength(summaryHasFailures ? 1 : 0)
        if (summaryHasFailures) {
          expect(
            container.querySelector('[data-testid="failed-attempt-a0"]'),
          ).not.toBeNull()
          expect(
            container.querySelector('[data-testid="failed-task-task:one"]'),
          ).not.toBeNull()
        }
      })
    },
  )
}

test(
  [
    'given a stopped session',
    'when its card is rendered',
    'it should show the stopped label, square icon and neutral tone',
  ].join(', '),
  async () => {
    // given
    const session = { ...fixture(), status: 'stopped' as const }
    // when
    await withCard(session, [], false, (container) => {
      // then
      expect(container.textContent).toContain('stopped')
      expect(container.querySelector('.lucide-square')).toBeTruthy()
      expect(container.innerHTML).toContain('border-border text-dim')
    })
  },
)

const HOUR = 3_600_000
const cardGap = (): SessionSummary => {
  const base = fixture()
  return {
    ...base,
    status: 'success',
    started_at: at(-9.5 * HOUR),
    ended_at: at(0),
    activityRuns: [
      {
        ...base.activityRuns[0],
        activity_run_id: 'a0',
        owner: 'agent0',
        kind: 'agent',
        status: 'success',
        started_at: at(-9.5 * HOUR),
        ended_at: at(-4.5 * HOUR),
      },
      {
        ...base.activityRuns[1],
        activity_run_id: 'a1',
        owner: 'agent1',
        kind: 'agent',
        status: 'success',
        started_at: at(-1.5 * HOUR),
        ended_at: at(0),
      },
    ] as SessionSummary['activityRuns'],
  }
}
const cardHeadings = (container: HTMLDivElement) => [
  ...container.querySelectorAll<HTMLSpanElement>(
    '[data-testid="timeline-heading"]',
  ),
]
const cardHeadingLeft = (container: HTMLDivElement, label: string) =>
  Number.parseFloat(
    cardHeadings(container).find((heading) => heading.textContent === label)
      ?.style.left ?? '',
  )

test(
  [
    'given a finished card with an idle wait @SC6 @SC7 @SC8',
    'when drawing headings and every event dot',
    'it should remove idle space without an ellipsis and retain fractional positions',
  ].join(', '),
  async () => {
    // given
    const session = cardGap()
    const events = [
      event('early', -9 * HOUR),
      event('before-wait', -5 * HOUR),
      event('resumed', (-1.5 + 1 / 6) * HOUR, { activity_run_id: 'a1' }),
    ]

    // when
    await withCard(session, events, false, (container) => {
      // then
      expect(
        cardHeadings(container).map((heading) => heading.textContent),
      ).toEqual(['0s', '1h', '2h', '3h', '4h', '8h', '9h'])
      expect(
        cardHeadingLeft(container, '8h') - cardHeadingLeft(container, '4h'),
      ).toBeCloseTo(
        cardHeadingLeft(container, '4h') - cardHeadingLeft(container, '3h'),
        10,
      )
      const dots = [
        ...container.querySelectorAll<HTMLSpanElement>('[title^="tool_call"]'),
      ]
      expect(dots).toHaveLength(events.length)
      const resumed = dots.find((dot) => dot.title.endsWith('at 8h10m'))
      expect(Number.parseFloat(resumed?.style.left ?? '')).toBeGreaterThan(
        cardHeadingLeft(container, '8h'),
      )
      expect(Number.parseFloat(resumed?.style.left ?? '')).toBeLessThan(
        cardHeadingLeft(container, '9h'),
      )
    })
  },
)

test(
  [
    'given continuous activity without intermediate dots @SC6',
    'when rendering its card',
    'it should retain every occupied hour',
  ].join(', '),
  async () => {
    // given
    const base = cardGap()
    const session = {
      ...base,
      started_at: at(-3.5 * HOUR),
      activityRuns: [
        {
          ...base.activityRuns[0],
          started_at: at(-3.5 * HOUR),
          ended_at: at(0),
        },
      ] as SessionSummary['activityRuns'],
    }

    // when
    await withCard(session, [], false, (container) => {
      // then
      expect(
        cardHeadings(container).map((heading) => heading.textContent),
      ).toEqual(['0s', '1h', '2h', '3h'])
    })
  },
)

test(
  [
    'given an engineer row in the wait @SC6',
    'when rendering a card with no dot for it',
    'it should leave out that idle hour',
  ].join(', '),
  async () => {
    // given
    const base = cardGap()
    const session = {
      ...base,
      activityRuns: [
        ...base.activityRuns,
        {
          ...base.activityRuns[0],
          activity_run_id: 'engineer',
          kind: 'engineer' as const,
          started_at: at((6 + 1 / 3 - 9.5) * HOUR),
          ended_at: at(0),
        },
      ] as SessionSummary['activityRuns'],
    }

    // when
    await withCard(session, [], false, (container) => {
      // then
      expect(
        cardHeadings(container).map((heading) => heading.textContent),
      ).toEqual(['0s', '1h', '2h', '3h', '4h', '8h', '9h'])
    })
  },
)

for (const folded of [false, true]) {
  test(
    [
      `given a dot during the wait owned by a ${folded ? 'folded' : 'visible'} row @SC6 @SC8`,
      'when rendering the card',
      'it should keep the hour exactly when the dot is drawn',
    ].join(', '),
    async () => {
      // given
      const base = cardGap()
      const session = {
        ...base,
        activityRuns: [
          ...base.activityRuns,
          ...(folded
            ? [2, 3, 4].map((index) => ({
                ...base.activityRuns[0],
                activity_run_id: `a${index}`,
                owner: `agent${index}`,
              }))
            : []),
        ] as SessionSummary['activityRuns'],
      }
      const events = [
        event('wait', (6 + 1 / 3 - 9.5) * HOUR, {
          activity_run_id: folded ? 'a4' : 'a0',
        }),
      ]

      // when
      await withCard(session, events, false, (container) => {
        // then
        const labels = cardHeadings(container).map(
          (heading) => heading.textContent,
        )
        expect(labels).toEqual(
          folded
            ? ['0s', '1h', '2h', '3h', '4h', '8h', '9h']
            : ['0s', '1h', '2h', '3h', '4h', '6h', '8h', '9h'],
        )
        if (folded) {
          expect(container.textContent).toContain('+2 more agents')
        } else {
          const dot = container.querySelector<HTMLSpanElement>(
            '[title^="tool_call"]',
          )
          expect(Number.parseFloat(dot?.style.left ?? '')).toBeGreaterThan(
            cardHeadingLeft(container, '6h'),
          )
          expect(Number.parseFloat(dot?.style.left ?? '')).toBeLessThan(
            cardHeadingLeft(container, '8h'),
          )
        }
      })
    },
  )
}

const NOW = Date.parse('2026-11-26T00:02:00Z')
const at = (offset: number) => new Date(NOW + offset).toISOString()
const fixture = (): SessionSummary => ({
  run_id: 'run',
  workspace: 'one',
  workspace_label: 'one',
  repository: 'app',
  repository_root: '/srv/private/app',
  workspace_root: '/srv/private/tree',
  repository_location: '…/private/app',
  workspace_location: '…/private/tree',
  branch: 'feature',
  name: 'build',
  lifecycle: 'sdlc',
  request: 'do work',
  status: 'running',
  started_at: at(-10000),
  ended_at: at(0),
  total_cost: 1,
  total_tokens: 100,
  archived: 0,
  engineer: 'tester',
  exhaustedReturns: [],
  failedAttempts: [],
  failedTasks: [],
  regressions: {},
  activity_run_count: 5,
  activityRuns: Array.from({ length: 5 }, (_, i) => ({
    activity_run_id: `a${i}`,
    run_id: 'run',
    kind: 'agent',
    owner: `agent${i}`,
    name: 'build',
    seq: i,
    description: '',
    error: '',
    status: 'running',
    started_at: at(-10000),
    ended_at: at(0),
  })),
  agents: [
    {
      run_id: 'run',
      agent: 'agent0',
      model: 'test-model',
      coding_agent: 'pi',
      session_id: 's',
      color: '#00aaff',
      context_tokens: 0,
      context_window: 0,
      created_at: at(0),
      last_used_at: at(0),
    },
  ],
})
const event = (
  id: string,
  offset: number,
  patch: Partial<EventRow> = {},
): EventRow => ({
  rowid: 1,
  event_id: id,
  run_id: 'run',
  activity_run_id: 'a0',
  parent_id: '',
  type: 'tool_call',
  name: 'read x',
  payload_json: '{}',
  tokens: 0,
  started_at: at(offset),
  ended_at: at(offset),
  ...patch,
})
const withCard = async (
  session: SessionSummary,
  events: readonly EventRow[],
  refused: boolean,
  check: (
    container: HTMLDivElement,
    archived: Mock<(id: string) => void>,
    problems: Mock<(problem: string) => void>,
  ) => Promise<void> | void,
  currentColors: Readonly<Record<string, string>> = {},
) => {
  GlobalRegistrator.register()
  const archived = mock((_id: string) => {})
  const problems = mock((_problem: string) => {})
  const Component = createSessionCard({
    ActivityRunDots: Dots,
    useCardEvents: (runId, running, workspace) => {
      expect([runId, running, workspace]).toEqual([
        'run',
        session.status === 'running',
        session.workspace,
      ])
      return events
    },
    archiveSession: (runId, value, workspace) => {
      expect([runId, value, workspace]).toEqual([
        'run',
        true,
        session.workspace,
      ])
      return Promise.resolve(
        refused
          ? { ok: false, problem: 'token refused' }
          : { ok: true, data: {} },
      )
    },
  })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const props: ComponentProps<ReturnType<typeof createSessionCard>> = {
    session,
    nowMs: NOW,
    workspaceRole: 'blue',
    currentColors,
    onArchived: archived,
    onRefused: problems,
  }
  try {
    await act(() => root.render(<Component {...props} />))
    await check(container, archived, problems)
  } finally {
    await act(() => root.unmount())
    container.remove()
    await GlobalRegistrator.unregister()
  }
}

test(
  [
    'given a running card with display locations and timeline events',
    'when rendering and archiving',
    'it should show safe titles and delegate the original run address',
  ].join(', '),
  async () => {
    // given
    const session = fixture()
    const events = [
      event('early', -9000),
      event('latest', -1000),
      event('bad', 0, { started_at: 'bad' }),
      event('unknown', 0, { activity_run_id: 'unknown' }),
      event('no-owner', 0, { activity_run_id: '' }),
      event('ignored', 0, { type: 'narration' }),
    ]
    // when
    await withCard(
      session,
      events,
      false,
      async (container, archived, problems) => {
        // then
        expect(
          container
            .querySelector('[data-testid=session-repository]')
            ?.getAttribute('title'),
        ).toBe(session.repository_location)
        expect(
          container
            .querySelector('[data-testid=session-branch]')
            ?.getAttribute('title'),
        ).toBe(session.workspace_location)
        expect(container.innerHTML).not.toContain(session.repository_root ?? '')
        expect(container.innerHTML).not.toContain(session.workspace_root ?? '')
        expect(container.textContent).toContain('+2 more agents')
        expect(
          container.querySelector('[title="agent0 test-model"]'),
        ).not.toBeNull()
        expect(container.querySelectorAll('[title^="tool_call"]')).toHaveLength(
          2,
        )
        // when
        await act(() => container.querySelector('button')?.click())
        // then
        expect(archived.mock.calls.flat()).toEqual(['run'])
        expect(problems.mock.calls.flat()).toEqual([])
      },
    )
  },
)

test(
  [
    'given an unrecorded card without agent runs',
    'when an archive is refused',
    'it should use safe fallbacks and restore the card with the reason',
  ].join(', '),
  async () => {
    // given
    const session = {
      ...fixture(),
      repository_location: undefined,
      workspace_location: undefined,
      status: 'fail' as const,
      activityRuns: [],
      agents: [],
      started_at: '',
      ended_at: '',
      name: '',
      lifecycle: '',
      total_cost: 0,
      total_tokens: 0,
    }
    // when
    await withCard(session, [], true, async (container, archived, problems) => {
      // then
      expect(
        container
          .querySelector('[data-testid=session-repository]')
          ?.getAttribute('title'),
      ).toBe('repository not recorded')
      expect(
        container
          .querySelector('[data-testid=session-branch]')
          ?.getAttribute('title'),
      ).toBe('one')
      expect(container.textContent).toContain('no agent activity yet')
      // when
      await act(() => container.querySelector('button')?.click())
      // then
      expect(archived.mock.calls.flat()).toEqual(['run', ''])
      expect(problems.mock.calls.flat()).toEqual(['token refused'])
    })
  },
)

test(
  [
    'given a home-named workspace with no display location',
    'when rendering its card',
    'it should use the safe workspace label in the branch tooltip',
  ].join(', '),
  async () => {
    // given
    const session = {
      ...fixture(),
      workspace: 'ada',
      workspace_label: '~',
      workspace_location: undefined,
    }
    // when
    await withCard(session, [], false, (container) => {
      // then
      expect(
        container
          .querySelector('[data-testid=session-branch]')
          ?.getAttribute('title'),
      ).toBe('~')
      expect(container.textContent).not.toContain('ada')
      for (const element of container.querySelectorAll('[title]')) {
        expect(element.getAttribute('title')).not.toContain('ada')
      }
    })
  },
)

test(
  [
    'given a finished card with event-derived bounds',
    'when rendering a small roster',
    'it should draw non-live dots and fall back to event times',
  ].join(', '),
  async () => {
    // given
    const source = fixture()
    const session = {
      ...source,
      status: 'success' as const,
      started_at: '',
      ended_at: '',
      activityRuns: [
        ...source.activityRuns.slice(0, 1),
        {
          ...source.activityRuns[0],
          activity_run_id: 'duplicate',
          kind: 'agent' as const,
          owner: 'agent0',
        },
        { ...source.activityRuns[0], kind: 'code' as const, owner: '' },
      ],
    } as SessionSummary
    // when
    await withCard(session, [event('one', -1000)], false, (container) => {
      // then
      expect(container.querySelectorAll('[title^="tool_call"]')).toHaveLength(1)
      expect(container.textContent).not.toContain('more agents')
    })
  },
)

test(
  [
    'given a card without valid dates or events',
    'when rendering its agent row',
    'it should use the current time and a minimum span',
  ].join(', '),
  async () => {
    // given
    const source = fixture()
    const session = {
      ...source,
      status: 'success' as const,
      started_at: '',
      ended_at: '',
      activityRuns: source.activityRuns.slice(0, 1),
      agents: [],
    }
    // when
    await withCard(session, [], false, (container) => {
      // then
      expect(container.textContent).toContain('agent0')
      expect(container.querySelectorAll('[title^="tool_call"]')).toHaveLength(0)
    })
  },
)
