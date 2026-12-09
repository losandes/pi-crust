import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { ActivityRun } from '../typedefs/activity-run'
import type { TRegressionMarks } from '../usecases/derive-regressions'
import { ActivityRunDots } from './ActivityRunDots'

const activity = (id: string, status: ActivityRun['status']): ActivityRun => ({
  activity_run_id: id,
  run_id: 'run',
  name: 'build',
  kind: 'agent',
  owner: 'builder',
  seq: 1,
  description: '',
  error: '',
  status,
  started_at: id,
  ended_at: '',
})
test(
  [
    'given build then an exhausted plan and a resumed plan @SC1 @SC6',
    'when rendering their marks',
    'it should retain the failed entry between successful runs',
  ].join(', '),
  async () => {
    // given
    const runs: ActivityRun[] = [
      { ...activity('build', 'success'), started_at: '2026-01-01T00:00:01Z' },
      {
        ...activity('exhausted:e', 'fail'),
        name: 'plan',
        seq: null,
        started_at: '2026-01-01T00:00:02Z',
        ended_at: null,
        description: 'did not run — no attempts left',
      },
      {
        ...activity('resumed', 'success'),
        name: 'plan',
        started_at: '2026-01-01T00:00:03Z',
      },
    ]
    // when
    await withDots(runs, new Map(), (container) => {
      // then
      const marks = [...container.querySelectorAll('[title]')]
      expect(marks.map((mark) => mark.textContent)).toEqual(['●', '✗', '●'])
      expect(marks.map((mark) => mark.getAttribute('title'))).toEqual([
        'build — success',
        'plan — fail',
        'plan — success',
      ])
    })
  },
)

for (const scenario of [
  'attempt',
  'steer',
  'task',
  'regression',
  'task-only',
] as const) {
  test(
    [
      `given ${scenario} marks @SC1 @SC2 @SC3 @SC4 @SC7`,
      'when rendering the row',
      'it should preserve choices and place failures in start-time order',
    ].join(', '),
    async () => {
      // given
      const first = {
        ...activity(
          'first',
          scenario === 'attempt' || scenario === 'steer'
            ? 'superseded'
            : 'success',
        ),
        name: scenario === 'steer' ? 'plan' : 'build',
        started_at: '2026-01-01T00:00:01Z',
      }
      const second = {
        ...activity('second', 'success'),
        started_at: '2026-01-01T00:00:03Z',
      }
      const task = {
        ...activity('task:one', 'fail'),
        name: 'verify-all',
        started_at: '2026-01-01T00:00:02Z',
      }
      const tasks = ['task', 'regression', 'task-only'].includes(scenario)
        ? [task]
        : []
      const runs =
        scenario === 'task-only'
          ? []
          : scenario === 'steer' || scenario === 'regression'
            ? [first]
            : [second, first]
      const regressions =
        scenario === 'regression'
          ? new Map([['first', { rejected: false, to: 'plan' }]])
          : new Map()
      // when
      await withDots(
        runs,
        regressions,
        (container) => {
          // then
          const marks = [...container.querySelectorAll('[title]')]
          expect(marks.map((mark) => mark.textContent)).toEqual(
            scenario === 'attempt'
              ? ['✗', '●']
              : scenario === 'steer'
                ? ['○']
                : scenario === 'regression'
                  ? ['↶', '✗']
                  : scenario === 'task-only'
                    ? ['✗']
                    : ['●', '✗', '●'],
          )
          const failed = marks.find((mark) => mark.textContent === '✗')
          if (failed) {
            expect(failed.classList.contains('text-fail')).toBe(true)
            expect(failed.getAttribute('title')).toBe(
              scenario === 'attempt'
                ? 'build — failed, replaced by a later attempt'
                : 'verify-all — repository task failed',
            )
          }
          if (scenario === 'steer') {
            expect(marks[0]?.getAttribute('title')).toBe('plan — superseded')
            expect(marks[0]?.classList.contains('text-fail')).toBe(false)
          }
          if (scenario === 'regression')
            expect(marks[0]?.classList.contains('text-warn')).toBe(true)
        },
        new Set(scenario === 'attempt' ? ['first'] : []),
        tasks,
      )
    },
  )
}

const withDots = async (
  activityRuns: readonly ActivityRun[],
  regressions: TRegressionMarks,
  check: (container: HTMLDivElement) => void,
  failedAttempts: ReadonlySet<string> = new Set(),
  failedTasks: readonly ActivityRun[] = [],
) => {
  GlobalRegistrator.register()
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(() =>
      root.render(
        <ActivityRunDots
          activityRuns={activityRuns}
          regressions={regressions}
          failedAttempts={failedAttempts}
          failedTasks={failedTasks}
        />,
      ),
    )
    check(container)
  } finally {
    await act(() => root.unmount())
    await GlobalRegistrator.unregister()
  }
}

test(
  [
    'given no Activity runs',
    'when rendering dots',
    'it should keep the placeholder',
  ].join(', '),
  async () => {
    // given
    const runs: readonly ActivityRun[] = []
    // when
    await withDots(runs, new Map(), (container) => {
      // then
      expect(container.textContent).toBe('—')
    })
  },
)

for (const [status, glyph, tone] of [
  ['success', '●', 'text-ok'],
  ['fail', '✗', 'text-fail'],
  ['running', '◐', 'text-busy'],
  ['queued', '○', 'text-faint'],
  [null, '○', undefined],
] as const) {
  test(
    [
      `given a ${status} run without a regression`,
      'when rendering dots',
      'it should preserve its status mark and title',
    ].join(', '),
    async () => {
      // given
      const run = activity('a', status)
      // when
      await withDots([run], new Map(), (container) => {
        const mark = container.querySelector('[title]')
        // then
        expect(mark?.textContent).toBe(glyph)
        expect(mark?.getAttribute('title')).toBe(`build — ${status ?? ''}`)
        if (tone) expect(mark?.classList.contains(tone)).toBe(true)
      })
    },
  )
}

for (const status of ['success', 'fail'] as const) {
  test(
    [
      `given two build runs and a ${status} asker`,
      'when rendering dots',
      'it should mark only a successful attributed run',
    ].join(', '),
    async () => {
      // given
      const regressions = new Map([['a', { rejected: false, to: 'plan' }]])
      // when
      await withDots(
        [activity('a', status), activity('b', 'success')],
        regressions,
        (container) => {
          const marks = [...container.querySelectorAll('[title]')]
          // then
          expect(marks.map((mark) => mark.textContent)).toEqual([
            status === 'success' ? '↶' : '✗',
            '●',
          ])
          expect(
            marks[0]?.classList.contains(
              status === 'success' ? 'text-warn' : 'text-fail',
            ),
          ).toBe(true)
          expect(marks[0]?.classList.contains('text-ok')).toBe(false)
          expect(marks[0]?.getAttribute('title')).toBe(
            status === 'success'
              ? 'build — chose to send the run back to plan'
              : 'build — fail',
          )
          expect(marks[1]?.getAttribute('title')).toBe('build — success')
          expect(marks[1]?.classList.contains('text-ok')).toBe(true)
        },
      )
    },
  )
}

test(
  [
    'given a successful rejected review',
    'when rendering its dot',
    'it should draw the warning choice and review title',
  ].join(', '),
  async () => {
    // given
    const runs = [{ ...activity('review', 'success'), name: 'plan-readiness' }]
    // when
    await withDots(
      runs,
      new Map([['review', { rejected: true, to: '' }]]),
      (container) => {
        // then
        const mark = container.querySelector('[title]')
        expect(mark?.textContent).toBe('↶')
        expect(mark?.classList.contains('text-warn')).toBe(true)
        expect(mark?.getAttribute('title')).toBe(
          'plan-readiness — chose to send the run back: did not approve',
        )
      },
    )
  },
)
