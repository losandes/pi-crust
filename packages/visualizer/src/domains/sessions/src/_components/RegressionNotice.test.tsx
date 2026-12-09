import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { RegressionNotice } from './RegressionNotice'

const longFinding = `First finding ${'x'.repeat(600)}\nSecond paragraph`
const longReason = `First reason ${'y'.repeat(600)}\nSecond paragraph`
for (const { label, rejected, blocking, to, because, revisedBy } of [
  {
    label: 'review findings and revision',
    rejected: true,
    blocking: [longFinding, 'second finding'],
    to: '',
    because: '',
    revisedBy: 'revise-plan',
  },
  {
    label: 'review with no findings or revision',
    rejected: true,
    blocking: [],
    to: '',
    because: '',
    revisedBy: undefined,
  },
  {
    label: 'return with complete reason',
    rejected: false,
    blocking: [],
    to: 'plan',
    because: longReason,
    revisedBy: undefined,
  },
  {
    label: 'return without reason',
    rejected: false,
    blocking: [],
    to: 'plan',
    because: '',
    revisedBy: undefined,
  },
  {
    label: 'return with blank reason',
    rejected: false,
    blocking: [],
    to: 'plan',
    because: ' \n ',
    revisedBy: undefined,
  },
  {
    label: 'review and return together',
    rejected: true,
    blocking: [longFinding],
    to: 'plan',
    because: longReason,
    revisedBy: 'revise',
  },
]) {
  test(
    [
      `given ${label}`,
      'when rendering its notice',
      'it should explain the complete choice without hovering',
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
            <RegressionNotice
              name="review"
              regression={{ rejected, blocking, to, because }}
              revisedBy={revisedBy}
            />,
          ),
        )
        const notice = container.querySelector(
          '[data-testid="regression-notice"]',
        )
        const glyph = notice?.querySelector('[aria-hidden="true"]')
        // then
        expect(glyph?.textContent).toBe('↶')
        expect(glyph?.classList.contains('text-warn')).toBe(true)
        if (rejected) {
          expect(notice?.textContent).toContain('review did not approve')
          expect(
            [...container.querySelectorAll('li')].map(
              (item) => item.textContent,
            ),
          ).toEqual(blocking)
          for (const item of container.querySelectorAll('li'))
            expect(item.classList.contains('whitespace-pre-wrap')).toBe(true)
          if (!blocking.length)
            expect(notice?.textContent).toContain(
              'no blocking findings recorded',
            )
          expect(notice?.textContent).toContain(
            revisedBy
              ? `${revisedBy} redid the work`
              : 'no revising run answered this review',
          )
        }
        if (to) {
          expect(notice?.textContent).toContain(
            'review asked to return to plan',
          )
          expect(notice?.textContent).toContain(
            because.trim() ? because : 'no reason recorded',
          )
          expect(
            container.querySelector('p.whitespace-pre-wrap')?.textContent,
          ).toBe(because.trim() ? because : 'no reason recorded')
        }
        if (rejected && to)
          expect((notice?.textContent ?? '').indexOf(longFinding)).toBeLessThan(
            (notice?.textContent ?? '').indexOf('asked to return'),
          )
      } finally {
        await act(() => root.unmount())
        await GlobalRegistrator.unregister()
      }
    },
  )
}
