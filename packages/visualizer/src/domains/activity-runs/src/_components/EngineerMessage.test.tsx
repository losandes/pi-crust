import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { fmtClock } from '@/lib/format'
import { EngineerMessage } from './EngineerMessage'

for (const at of [Date.parse('2026-01-01T12:34:56.000Z'), Number.NaN]) {
  test(
    [
      `given an engineer message with ${Number.isFinite(at) ? 'a recorded' : 'an unknown'} time`,
      'when rendered in the chat view',
      'it should show the blue panel, attribution and complete multiline text',
    ].join(', '),
    async () => {
      // given
      GlobalRegistrator.register()
      const container = document.createElement('div')
      document.body.append(container)
      const root = createRoot(container)
      const message = {
        from: 'alice',
        label: 'answer',
        at,
        text: 'first line\n\nlast line',
      }
      try {
        // when
        await act(() => root.render(<EngineerMessage message={message} />))
        // then
        const panel = container.querySelector(
          '[data-testid="engineer-message"]',
        )
        expect(panel?.classList.contains('bg-blue')).toBe(true)
        expect(panel?.classList.contains('text-on-blue')).toBe(true)
        expect(panel?.textContent).toContain('alice · answer')
        expect(panel?.querySelector('p')?.textContent).toBe(message.text)
        expect(
          panel?.querySelector('p')?.classList.contains('whitespace-pre-wrap'),
        ).toBe(true)
        expect(panel?.querySelector('.text-faint')?.textContent).toBe(
          Number.isFinite(at)
            ? fmtClock(new Date(at).toISOString())
            : undefined,
        )
      } finally {
        await act(() => root.unmount())
        container.remove()
        await GlobalRegistrator.unregister()
      }
    },
  )
}
