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
    'given the dashboard in the app shell at the base tier',
    'when an element wider than the viewport is inserted among the session cards',
    'it should measure the page as wider than the viewport',
  ].join(', '),
  async () => {
    // given
    await withSessionPage(
      'dashboard',
      'base',
      themes[0],
      async (page, context) => {
        await expectPageFits(page, context)

        // when
        await page
          .locator('main a[href*="dashboard-"]')
          .first()
          .locator('..')
          .evaluate((grid) => {
            grid.insertAdjacentHTML(
              'beforeend',
              '<div style="min-width:200vw;height:1px"></div>',
            )
          })

        // then
        const geometry = await pageGeometry(page)
        expect(geometry.width, context).toBeGreaterThan(geometry.viewport + 1)
      },
    )
  },
  30_000,
)

for (const { tier, theme } of cases) {
  test.skipIf(!browserTestsEnabled)(
    [
      `given the dashboard in the app shell at the ${tier} tier under the ${theme.name} theme`,
      'when four sessions with long identifiers render',
      'it should not scroll sideways',
    ].join(', '),
    async () => {
      // given
      await withSessionPage('dashboard', tier, theme, async (page, context) => {
        // when
        await page
          .locator('main')
          .getByText(/unbroken-identifier-/)
          .filter({ visible: true })
          .first()
          .waitFor()

        // then
        await expectPageFits(page, context)
      })
    },
    30_000,
  )
}
