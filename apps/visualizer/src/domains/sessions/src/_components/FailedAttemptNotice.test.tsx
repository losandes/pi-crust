import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { FailedAttemptNotice } from './FailedAttemptNotice'

for (const checks of [
  [],
  [
    { gate: 'tasks', items: ['task test'] },
    { gate: 'files_non_empty', items: [] },
  ],
]) {
  test(
    [
      `given ${checks.length} failed gate verdicts @SC2 @SC5`,
      'when rendering the notice',
      'it should explain the replacement and recorded checks without hovering',
    ].join(', '),
    async () => {
      // given
      GlobalRegistrator.register()
      const container = document.createElement('div')
      const root = createRoot(container)
      try {
        // when
        await act(() =>
          root.render(
            <FailedAttemptNotice name="build" attempt={{ checks }} />,
          ),
        )
        // then
        const notice = container.querySelector(
          '[data-testid="failed-attempt-notice"]',
        )
        expect(notice?.querySelector('p')?.textContent).toBe(
          'build failed, and a later attempt replaced it',
        )
        expect(
          [...container.querySelectorAll('li')].map((li) => li.textContent),
        ).toEqual(checks.length ? ['tasks: task test', 'files_non_empty'] : [])
        expect(container.querySelectorAll('ul')).toHaveLength(
          checks.length ? 1 : 0,
        )
        expect(container.querySelector('[title]')).toBeNull()
        expect(notice?.querySelector('[aria-hidden="true"]')?.textContent).toBe(
          '✗',
        )
      } finally {
        await act(() => root.unmount())
        await GlobalRegistrator.unregister()
      }
    },
  )
}
