import { afterAll, expect, test } from 'bun:test'
import {
  browserTestsEnabled,
  closeBrowserSuite,
  openBrowserSuite,
} from '@/lib/testing'
import {
  cases,
  createWithSessionPage,
  expectPageFits,
  pageGeometry,
  themes,
} from './session-pages-fixture.test'

const suite = browserTestsEnabled ? await openBrowserSuite() : undefined
// shared-process: one Chromium and Vite server; each case has isolated storage and routes
afterAll(() => closeBrowserSuite(suite), 30_000)

const withSessionPage = createWithSessionPage(suite)

test.skipIf(!browserTestsEnabled)(
  [
    'given the trace in the app shell at the base tier with the detail panel open',
    'when an element wider than the viewport is inserted in the panel header',
    'it should measure the page as wider than the viewport',
  ].join(', '),
  async () => {
    // given
    await withSessionPage('trace', 'base', themes[0], async (page, context) => {
      await page.locator('button[title^="build — running"]').click()
      const tablist = page.getByRole('tablist', { name: 'activity detail' })
      await tablist.waitFor()
      const detail = page.locator('section').filter({ has: tablist })
      await expectPageFits(page, context)

      // when
      await detail.locator(':scope > header').evaluate((header) => {
        header.insertAdjacentHTML(
          'beforeend',
          '<div style="min-width:200vw;height:1px"></div>',
        )
      })

      // then
      const geometry = await pageGeometry(page)
      expect(geometry.width, context).toBeGreaterThan(geometry.viewport + 1)
    })
  },
  30_000,
)

for (const { tier, theme } of cases) {
  test.skipIf(!browserTestsEnabled)(
    [
      `given the trace in the app shell at the ${tier} tier under the ${theme.name} theme`,
      'when no activity is selected and then each detail tab is selected',
      'it should not scroll sideways in any state',
    ].join(', '),
    async () => {
      // given
      await withSessionPage('trace', tier, theme, async (page, context) => {
        // when, then
        const tablist = page.getByRole('tablist', { name: 'activity detail' })
        expect(await tablist.count()).toBe(0)
        await page
          .locator('main')
          .getByText(/unbroken-identifier-|long-directory\//)
          .filter({ visible: true })
          .first()
          .waitFor()
        await expectPageFits(page, `${context}, no selection`)
        await page.locator('button[title^="build — running"]').click()
        await tablist.waitFor()
        const tabs = tablist.getByRole('tab')
        const detail = page.locator('section').filter({ has: tablist })
        expect(await tabs.count(), context).toBe(4)
        for (const label of ['chat', 'highlights', 'context', 'events']) {
          // when
          const tab = tablist.getByRole('tab', {
            name: new RegExp(`^${label}\\b`, 'i'),
          })
          await tab.click()
          if (label === 'context') {
            await detail.getByRole('button', { name: /agent config/ }).click()
          }

          // then
          expect(
            await tab.getAttribute('aria-selected'),
            `${context}, ${label}`,
          ).toBe('true')
          await detail
            .getByText(/unbroken-identifier-|long-directory\//)
            .filter({ visible: true })
            .first()
            .waitFor()
          await expectPageFits(page, `${context}, ${label}`)
        }
      })
    },
    30_000,
  )
}
