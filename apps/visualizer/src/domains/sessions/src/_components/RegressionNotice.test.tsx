import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { RegressionNotice } from './RegressionNotice'

for (const because of [
  '',
  `First paragraph ${'x'.repeat(600)}\nSecond paragraph`,
]) {
  test(
    [
      `given a regression with ${because ? 'a complete multiline' : 'no'} reason`,
      'when rendering its notice',
      'it should expose the destination and recorded reason without hovering',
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
              name="build"
              regression={{ to: 'plan', because }}
            />,
          ),
        )
        const notice = container.querySelector(
          '[data-testid="regression-notice"]',
        )
        const glyph = notice?.querySelector('[aria-hidden="true"]')
        // then
        expect(notice?.textContent).toContain('build sent the run back to plan')
        expect(notice?.textContent).toContain(because || 'no reason recorded')
        expect(glyph?.textContent).toBe('↶')
        expect(glyph?.classList.contains('text-warn')).toBe(true)
      } finally {
        await act(() => root.unmount())
        await GlobalRegistrator.unregister()
      }
    },
  )
}
