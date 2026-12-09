import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { TExhaustedReturn } from '@shared/exhausted-returns'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ExhaustedReturnNotice } from './ExhaustedReturnNotice'

const reason = `the junction requirement conflicts with the cache ${'x'.repeat(250)}\nand the second line matters`
const causes = [
  'first attempt',
  "sent back by 'build': the junction requirement conflicts with the cache",
]
for (const { label, because, budget } of [
  { label: 'historical event', because: reason, budget: undefined },
  {
    label: 'two attempts',
    because: reason,
    budget: { attempts: 2, spent: causes },
  },
  {
    label: 'one attempt',
    because: reason,
    budget: { attempts: 1, spent: ['first attempt'] },
  },
  {
    label: 'empty causes',
    because: reason,
    budget: { attempts: 2, spent: [] },
  },
  { label: 'blank reason', because: ' \n ', budget: undefined },
]) {
  test(
    [
      `given ${label} @SC2 @SC3`,
      'when rendering the exhausted return notice',
      'it should explain what did not happen without hover or truncation',
    ].join(', '),
    async () => {
      // given
      GlobalRegistrator.register()
      const entry: TExhaustedReturn = {
        block: {
          activity_run_id: 'exhausted:e',
          run_id: 'run',
          seq: null,
          name: 'plan',
          kind: 'code',
          owner: 'pi-crust',
          description: 'did not run — no attempts left',
          status: 'fail',
          error: null,
          started_at: '',
          ended_at: null,
        },
        from: 'build',
        because,
        budget,
      }
      const container = document.createElement('div')
      const root = createRoot(container)
      try {
        // when
        await act(() => root.render(<ExhaustedReturnNotice entry={entry} />))
        // then
        const notice = container.querySelector(
          '[data-testid="exhausted-return-notice"]',
        )
        expect(notice?.textContent).toContain('plan did not run')
        expect(notice?.textContent).toContain('plan had no attempts left')
        expect(notice?.textContent).toContain('nothing ran')
        expect(notice?.textContent).toContain('no conversation, tokens or cost')
        expect(notice?.textContent).toContain('build asked to return to plan')
        expect(
          notice?.querySelector('p.whitespace-pre-wrap')?.textContent,
        ).toBe(because.trim() ? because : 'no reason recorded')
        expect(notice?.classList.contains('wrap-anywhere')).toBe(true)
        expect(container.querySelector('[title]')).toBeNull()
        expect(notice?.textContent).not.toMatch(
          /queued|pending|running|waiting/,
        )
        expect(notice?.querySelector('[aria-hidden="true"]')?.textContent).toBe(
          '✗',
        )
        if (budget) {
          expect(notice?.textContent).toContain(
            `plan had ${budget.attempts} ${budget.attempts === 1 ? 'attempt' : 'attempts'}`,
          )
          expect(
            [...container.querySelectorAll('ol li')].map(
              (li) => li.textContent,
            ),
          ).toEqual(budget.spent)
          expect(Boolean(container.querySelector('ol'))).toBe(
            budget.spent.length > 0,
          )
        } else {
          expect(notice?.textContent).not.toContain('attempts, spent on')
          expect(container.querySelector('ol')).toBeNull()
        }
      } finally {
        await act(() => root.unmount())
        await GlobalRegistrator.unregister()
      }
    },
  )
}
