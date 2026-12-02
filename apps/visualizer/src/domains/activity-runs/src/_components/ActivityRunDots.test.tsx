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
const withDots = async (
  activityRuns: readonly ActivityRun[],
  regressions: TRegressionMarks,
  check: (container: HTMLDivElement) => void,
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
