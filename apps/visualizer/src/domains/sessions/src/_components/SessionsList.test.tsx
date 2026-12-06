import { expect, mock, spyOn, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { ActivityRunDots } from '@/domains/activity-runs/trace'
import { PollIntervalContext } from '@/lib/polling'
import type { fetchSessions } from '../io/fetch-sessions'
import { FILTER_STORAGE_KEY } from '../state/filters-store'
import {
  NO_COLORS,
  noColors,
  type TCurrentColors,
} from '../typedefs/current-colors'
import type { SessionSummary } from '../typedefs/session'
import {
  createUseCurrentColors,
  type TUseCurrentColors,
} from '../usecases/use-current-colors'
import { createSessionCard } from './SessionCard'
import { createSessionsList } from './SessionsList'

test(
  [
    'given two repositories with different build colours @SC6',
    'when opening the sessions list',
    'it should pass each repository answer to its own card',
  ].join(', '),
  async () => {
    // given
    const rows = [
      fixture('one', '/first', 'first'),
      fixture('two', '/second', 'second'),
    ]
    const fetchColors = mock(async (_workspace: string, runId: string) => ({
      ...NO_COLORS,
      activities: { build: runId === 'one' ? 'lime' : 'rose' },
    }))
    await withList(async (container, mount) => {
      // when
      await mount(async () => rows, createUseCurrentColors(fetchColors))
      await waitFor(
        () =>
          container
            .querySelector('[data-card="two"]')
            ?.getAttribute('data-colors') === JSON.stringify({ build: 'rose' }),
      )
      // then
      expect(
        container
          .querySelector('[data-card="one"]')
          ?.getAttribute('data-colors'),
      ).toBe(JSON.stringify({ build: 'lime' }))
      expect(fetchColors.mock.calls).toEqual([
        ['one', 'one'],
        ['two', 'two'],
      ])
    })
  },
)

test(
  [
    'given five runs recording the same repository @SC8',
    'when opening the sessions list',
    'it should ask for current colours once',
  ].join(', '),
  async () => {
    // given
    const rows = Array.from({ length: 5 }, (_, index) =>
      fixture(`run${index}`, '/repo', 'repo'),
    )
    const fetchColors = mock(async () => NO_COLORS)
    await withList(async (container, mount) => {
      // when
      await mount(async () => rows, createUseCurrentColors(fetchColors))
      await waitFor(() => cards(container).length === 5)
      // then
      expect(fetchColors.mock.calls).toHaveLength(1)
    })
  },
)

test(
  [
    'given an open list refreshing five runs of one repository @SC8',
    'when at least twelve refresh responses arrive',
    'it should not ask for colours again',
  ].join(', '),
  async () => {
    // given
    const rows = Array.from({ length: 5 }, (_, index) =>
      fixture(`run${index}`, '/repo', 'repo'),
    )
    const fetcher = mock(async () => rows.map((row) => ({ ...row })))
    const fetchColors = mock(async () => NO_COLORS)
    await withList(async (container, mount) => {
      // when
      await mount(fetcher, createUseCurrentColors(fetchColors), 5)
      await waitFor(() => fetcher.mock.calls.length >= 12)
      // then
      expect(cards(container)).toHaveLength(5)
      expect(fetchColors.mock.calls).toHaveLength(1)
    })
  },
)

for (const pending of [false, true]) {
  test(
    [
      `given ${pending ? 'a pending' : 'an offline'} colour request @SC7`,
      'when opening the sessions list',
      'it should retain every card with empty current colours',
    ].join(', '),
    async () => {
      // given
      const rows = [
        fixture('one', '/repo', 'repo'),
        fixture('two', '/repo', 'repo'),
      ]
      const fetchColors = mock(() =>
        pending
          ? new Promise<TCurrentColors>(() => {})
          : Promise.resolve(noColors('offline')),
      )
      await withList(async (container, mount) => {
        // when
        await mount(async () => rows, createUseCurrentColors(fetchColors))
        await waitFor(() => cards(container).length === 2)
        // then
        expect(
          [...container.querySelectorAll('[data-card]')].map((card) =>
            card.getAttribute('data-colors'),
          ),
        ).toEqual(['{}', '{}'])
        expect(container.textContent).not.toContain('offline')
      })
    },
  )
}

const fixture = (
  run_id: string,
  repository_root: string,
  repository_location: string,
): SessionSummary => ({
  run_id,
  repository_root,
  repository_location,
  workspace_root: '',
  workspace: run_id,
  branch: run_id,
  lifecycle: 'build',
  name: '',
  request: '',
  status: 'success',
  engineer: '',
  archived: 0,
  started_at: '',
  ended_at: '',
  total_cost: 0,
  total_tokens: 0,
  exhaustedReturns: [],
  failedAttempts: [],
  failedTasks: [],
  regressions: {},
  activity_run_count: 0,
  activityRuns: [],
  agents: [],
})
const Card = ({
  session,
  onArchived,
  onRefused,
  currentColors,
}: ComponentProps<ReturnType<typeof createSessionCard>>) => (
  <div data-card={session.run_id} data-colors={JSON.stringify(currentColors)}>
    {session.run_id}
    <button type="button" onClick={() => onArchived(session.run_id)}>
      archive {session.run_id}
    </button>
    <button
      type="button"
      onClick={() => {
        onArchived('')
        onRefused('token refused')
      }}
    >
      restore {session.run_id}
    </button>
  </div>
)
const withList = async (
  check: (
    container: HTMLDivElement,
    mount: (
      fetcher: typeof fetchSessions,
      useColors?: TUseCurrentColors,
      pollMs?: number,
    ) => Promise<void>,
  ) => Promise<void>,
) => {
  GlobalRegistrator.register()
  const container = document.createElement('div')
  document.body.appendChild(container)
  let root = createRoot(container)
  let mounted = false
  const mount = async (
    fetcher: typeof fetchSessions,
    useCurrentColors: TUseCurrentColors = () => new Map(),
    pollMs?: number,
  ) => {
    if (mounted) {
      await act(() => root.unmount())
      root = createRoot(container)
    }
    mounted = true
    const Component = createSessionsList({
      fetchSessions: fetcher,
      useCurrentColors,
      SessionCard: Card,
    })
    await act(() => {
      root.render(
        pollMs === undefined ? (
          <Component />
        ) : (
          <PollIntervalContext.Provider value={pollMs}>
            <Component />
          </PollIntervalContext.Provider>
        ),
      )

      return Promise.resolve()
    })
  }
  try {
    await check(container, mount)
  } finally {
    await act(() => root.unmount())
    container.remove()
    await GlobalRegistrator.unregister()
  }
}
const repositoryButton = (container: HTMLDivElement) =>
  [...container.querySelectorAll('button')].find((button) =>
    button.textContent?.startsWith('repository'),
  )
const cards = (container: HTMLDivElement) =>
  [...container.querySelectorAll('[data-card]')].map((card) =>
    card.getAttribute('data-card'),
  )

test(
  [
    'given same-named repositories below home',
    'when opening the repository filter',
    'it should distinguish safe display titles',
  ].join(', '),
  async () => {
    // given
    const rows = [
      fixture('one', '/Users/ada/a/app', '~/a/app'),
      fixture('two', '/Users/ada/b/app', '~/b/app'),
    ]
    await withList(async (container, mount) => {
      // when
      await mount(async () => rows)
      await act(() => repositoryButton(container)?.click())
      // then
      expect(
        [...container.querySelectorAll('label span')].map((option) =>
          option.getAttribute('title'),
        ),
      ).toEqual(['~/a/app', '~/b/app'])
      expect(container.innerHTML).not.toContain('/Users/ada')
    })
  },
)

test(
  [
    'given home-named and ordinary workspace display labels',
    'when selecting the safe home option in the tree filter',
    'it should show safe option text and save the original workspace identity',
  ].join(', '),
  async () => {
    // given
    const rows = [
      {
        ...fixture('one', '/srv/app', '…app'),
        workspace: 'ada',
        workspace_label: '~',
      },
      {
        ...fixture('two', '/srv/app', '…app'),
        workspace: 'tree-b',
        workspace_label: 'tree-b',
      },
    ]
    await withList(async (container, mount) => {
      await mount(async () => rows)
      const tree = [...container.querySelectorAll('button')].find((button) =>
        button.textContent?.startsWith('tree'),
      )
      // when
      await act(() => tree?.click())
      // then
      const options = [...container.querySelectorAll('label')].filter((label) =>
        label.querySelector('span'),
      )
      expect(
        options.map((option) => option.querySelector('span')?.textContent),
      ).toEqual(['~', 'tree-b'])
      expect(options.some((option) => option.textContent === 'ada')).toBe(false)
      // when
      await act(() => options[0]?.querySelector('input')?.click())
      // then
      expect(cards(container)).toEqual(['one'])
      expect(
        JSON.parse(sessionStorage.getItem(FILTER_STORAGE_KEY) ?? '{}')
          .workspace,
      ).toEqual(['ada'])
    })
  },
)

for (const initiallyRedacted of [true, false]) {
  test(
    [
      `given a repository selection saved with redaction ${initiallyRedacted}`,
      'when reloading under the opposite setting',
      'it should retain raw identities and the same selected run',
    ].join(', '),
    async () => {
      // given
      const rows = [
        fixture('one', '/srv/acme/app', '…/acme/app'),
        fixture('two', '/mnt/acme/app', '…/acme/app'),
      ]
      const underSetting = (enabled: boolean) =>
        rows.map((row) => ({
          ...row,
          repository_location: enabled
            ? row.repository_location
            : row.repository_root,
        }))
      await withList(async (container, mount) => {
        await mount(async () => underSetting(initiallyRedacted))
        await act(() => repositoryButton(container)?.click())
        const options = [...container.querySelectorAll('label')].filter(
          (label) => label.querySelector('span'),
        )
        // then
        expect(options).toHaveLength(2)
        // when
        // Options sort by raw identity: /mnt first, then /srv, under both settings.
        const target = options[1]
        await act(() => target?.querySelector('input')?.click())
        // then
        expect(cards(container)).toEqual(['one'])
        expect(
          JSON.parse(sessionStorage.getItem(FILTER_STORAGE_KEY) ?? '{}')
            .repository,
        ).toEqual(['/srv/acme/app'])
        // when
        await mount(async () => underSetting(!initiallyRedacted))
        // then
        expect(cards(container)).toEqual(['one'])
      })
    },
  )
}

test(
  [
    'given a loaded list',
    'when dismissing filters and archiving then restoring a card',
    'it should retain panel and optimistic-write behavior',
  ].join(', '),
  async () => {
    // given
    const rows = [
      fixture('one', '/srv/a/app', '…/a/app'),
      fixture('two', '/srv/b/app', '…/b/app'),
    ]
    await withList(async (container, mount) => {
      await mount(async () => rows)
      // when
      await act(() => repositoryButton(container)?.click())
      await act(() =>
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
        ),
      )
      // then
      expect(repositoryButton(container)?.getAttribute('aria-expanded')).toBe(
        'false',
      )
      // when
      await act(() => repositoryButton(container)?.click())
      await act(() =>
        document.body.dispatchEvent(
          new Event('pointerdown', { bubbles: true }),
        ),
      )
      // then
      expect(repositoryButton(container)?.getAttribute('aria-expanded')).toBe(
        'false',
      )
      // when
      await act(() =>
        [...container.querySelectorAll('button')]
          .find((button) => button.textContent === 'archive one')
          ?.click(),
      )
      // then
      expect(cards(container)).toEqual(['two'])
      // when
      await act(() => {
        ;[...container.querySelectorAll('button')]
          .find((button) => button.textContent === 'restore two')
          ?.click()

        return Promise.resolve()
      })
      // then
      expect(cards(container)).toEqual(['one', 'two'])
      expect(container.textContent).toContain('token refused')
    })
  },
)

test(
  [
    'given a filter that matches no loaded session',
    'when selecting all again',
    'it should restore all cards',
  ].join(', '),
  async () => {
    // given
    await withList(async (container, mount) => {
      sessionStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({ repository: ['/missing'] }),
      )
      await mount(async () => [fixture('one', '/srv/a/app', '…/a/app')])
      // then
      expect(container.textContent).toContain('no runs match these filters')
      // when
      await act(() => repositoryButton(container)?.click())
      await act(() =>
        container
          .querySelector<HTMLInputElement>('input[type=checkbox]')
          ?.click(),
      )
      // then
      expect(cards(container)).toEqual(['one'])
    })
  },
)

for (const state of ['loading', 'empty', 'error'] as const) {
  test(
    [
      `given a ${state} session list`,
      'when rendering',
      'it should retain its existing status message',
    ].join(', '),
    async () => {
      // given
      await withList(async (container, mount) => {
        // when
        await mount(
          state === 'loading'
            ? () => new Promise(() => {})
            : state === 'error'
              ? () => {
                  return Promise.reject(new Error('offline'))
                }
              : async () => [],
        )
        // then
        expect(container.textContent).toContain(
          state === 'loading'
            ? 'loading sessions'
            : state === 'empty'
              ? 'no sessions yet'
              : 'api unreachable — retrying offline',
        )
      })
    },
  )
}

for (const taskFailure of [true, false]) {
  test(
    [
      `given a summary with ${taskFailure ? 'a failed task' : 'a failed replaced attempt'} @SC1 @SC3 @SC4`,
      'when rendering the list with real cards and dots',
      'it should draw ordered failures from the summary',
    ].join(', '),
    async () => {
      // given
      GlobalRegistrator.register()
      const container = document.createElement('div')
      const root = createRoot(container)
      const build = {
        activity_run_id: 'first',
        run_id: 'run',
        seq: 1,
        name: 'build',
        kind: 'agent' as const,
        owner: 'builder',
        description: '',
        status: 'success' as const,
        error: '',
        started_at: '2026-01-01T00:00:01Z',
        ended_at: '2026-01-01T00:00:02Z',
      }
      const session: SessionSummary = {
        ...fixture('run', '/fixture', 'fixture'),
        activityRuns: [
          { ...build, status: taskFailure ? 'success' : 'superseded' },
          {
            ...build,
            activity_run_id: 'second',
            seq: 2,
            started_at: '2026-01-01T00:00:03Z',
          },
        ],
        failedAttempts: taskFailure ? [] : ['first'],
        failedTasks: taskFailure
          ? [
              {
                ...build,
                activity_run_id: 'task:one',
                name: 'verify-all',
                kind: 'code',
                status: 'fail',
                started_at: '2026-01-01T00:00:02Z',
              },
            ]
          : [],
      }
      const RealCard = createSessionCard({
        useCardEvents: () => [],
        archiveSession: async () => ({ ok: true, data: {} }),
        ActivityRunDots,
      })
      const List = createSessionsList({
        useCurrentColors: () => new Map(),
        fetchSessions: async () => [session],
        SessionCard: RealCard,
      })
      try {
        // when
        await act(() => {
          root.render(<List />)
        })
        await waitFor(
          () => container.querySelector('[title*="failed"]') !== null,
        )
        // then
        const marks = [...container.querySelectorAll('[title]')].filter(
          (el) =>
            el.getAttribute('title')?.startsWith('build —') ||
            el.getAttribute('title')?.startsWith('verify-all —'),
        )
        expect(marks.map((el) => el.textContent)).toEqual(
          taskFailure ? ['●', '✗', '●'] : ['✗', '●'],
        )
        expect(marks[taskFailure ? 1 : 0]?.getAttribute('title')).toBe(
          taskFailure
            ? 'verify-all — repository task failed'
            : 'build — failed, replaced by a later attempt',
        )
      } finally {
        await act(() => root.unmount())
        await GlobalRegistrator.unregister()
      }
    },
  )
}

const waitFor = async (predicate: () => boolean) => {
  for (let attempt = 0; attempt < 200 && !predicate(); attempt += 1) {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
  }
  expect(predicate()).toBe(true)
}

for (const nextStarted of [true, false]) {
  test(
    [
      `given a live list before ${nextStarted ? 'the next Activity starts' : 'the run ends'}`,
      'when the next summary response arrives',
      'it should commit the choice with every displayed status and make no extra request',
    ].join(', '),
    async () => {
      // given
      GlobalRegistrator.register()
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      const fetchSpy = spyOn(globalThis, 'fetch')
      const pending = new Map<number, (rows: SessionSummary[]) => void>()
      const fetcher: typeof fetchSessions = () =>
        new Promise((resolve) => {
          pending.set(pending.size, resolve)
        })
      const Card = createSessionCard({
        useCardEvents: () => [],
        archiveSession: async () => ({ ok: true, data: {} }),
        ActivityRunDots,
      })
      const List = createSessionsList({
        useCurrentColors: () => new Map(),
        fetchSessions: fetcher,
        SessionCard: Card,
      })
      const review = {
        activity_run_id: 'review',
        run_id: 'live',
        seq: 1,
        name: 'plan-readiness',
        kind: 'agent' as const,
        owner: 'reviewer',
        description: '',
        status: 'running' as const,
        error: '',
        started_at: '2026-01-01T00:00:00Z',
        ended_at: '',
      }
      const first: SessionSummary = {
        ...fixture('live', '/fixture', '…/fixture'),
        status: 'running',
        started_at: review.started_at,
        activityRuns: [review],
        activity_run_count: 1,
      }
      const second: SessionSummary = {
        ...first,
        status: nextStarted ? 'running' : 'fail',
        activityRuns: [
          { ...review, status: 'success' },
          ...(nextStarted
            ? [
                {
                  ...review,
                  activity_run_id: 'revision',
                  seq: 2,
                  name: 'revise-plan',
                  status: 'running' as const,
                  started_at: '2026-01-01T00:00:01Z',
                },
              ]
            : []),
        ],
        regressions: { review: { rejected: true, to: '' } },
      }
      const violations = new Map<number, string>()
      const conditionShown = () =>
        nextStarted
          ? container.querySelector('[title="revise-plan — running"]') !== null
          : [...container.querySelectorAll('span')].some(
              (span) => span.textContent === 'fail',
            )
      const choice = () =>
        container.querySelector('[title^="plan-readiness —"]')
      const observer = new MutationObserver(() => {
        if (conditionShown() && choice()?.textContent !== '↶')
          violations.set(violations.size, 'status preceded choice')
      })
      try {
        await act(() =>
          root.render(
            <PollIntervalContext.Provider value={5}>
              <List />
            </PollIntervalContext.Provider>,
          ),
        )
        await waitFor(() => pending.has(0))
        await act(() => pending.get(0)?.([first]))
        await waitFor(
          () => choice()?.getAttribute('title') === 'plan-readiness — running',
        )
        observer.observe(container, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        })
        await waitFor(() => pending.has(1))
        expect(choice()?.textContent).toBe('◐')
        expect(conditionShown()).toBe(false)
        // when
        await act(() => pending.get(1)?.([second]))
        await waitFor(conditionShown)
        // then
        expect(choice()?.textContent).toBe('↶')
        expect(choice()?.classList.contains('text-warn')).toBe(true)
        expect(choice()?.getAttribute('title')).toBe(
          'plan-readiness — chose to send the run back: did not approve',
        )
        expect([...violations.values()]).toEqual([])
        expect(fetchSpy).not.toHaveBeenCalled()
      } finally {
        observer.disconnect()
        fetchSpy.mockRestore()
        await act(() => root.unmount())
        container.remove()
        await GlobalRegistrator.unregister()
      }
    },
  )
}
