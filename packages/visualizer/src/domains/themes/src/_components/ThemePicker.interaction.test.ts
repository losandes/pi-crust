import { afterAll, expect, test } from 'bun:test'
import type { Page } from 'playwright'
import {
  browserTestsEnabled,
  closeBrowserSuite,
  openBrowserSuite,
  withSuitePage,
} from '@/lib/testing'

const HARNESS_HTML = `<!doctype html>
<html><body>
<div id="picker"></div>
<script type="module" src="/src/domains/themes/src/_components/__fixtures__/theme-picker-harness.tsx"></script>
</body></html>`

const BUILTIN_THEMES = [
  { name: 'auto', label: 'Match the system', builtin: true, css: '' },
  { name: 'light', label: 'Light', builtin: true, css: '' },
  { name: 'dark', label: 'Dark', builtin: true, css: '' },
]

const TWELVE_THEMES = [
  ...BUILTIN_THEMES,
  { name: 'high-contrast', label: 'High contrast', builtin: false, css: '' },
  { name: 'ocean', label: 'Ocean', builtin: false, css: '' },
  { name: 'forest', label: 'Forest', builtin: false, css: '' },
  { name: 'sunset', label: 'Sunset', builtin: false, css: '' },
  { name: 'midnight', label: 'Midnight', builtin: false, css: '' },
  { name: 'rose', label: 'Rose', builtin: false, css: '' },
  { name: 'slate', label: 'Slate', builtin: false, css: '' },
  { name: 'amber', label: 'Amber', builtin: false, css: '' },
  { name: 'mono', label: 'Mono', builtin: false, css: '' },
]

const suite = browserTestsEnabled ? await openBrowserSuite() : undefined
// shared-process: one browser and dev server per file; each test opens its own context
afterAll(() => closeBrowserSuite(suite), 30_000)

const withPage = (
  themes: readonly {
    name: string
    label: string
    builtin: boolean
    css: string
  }[],
  run: (page: Page, base: string) => Promise<void>,
) => {
  // Each call gets a fresh browser context, so one theme choice in storage
  // cannot leak into another call.
  return withSuitePage(suite)({}, async (page, { base }) => {
    await page.route('**/__diag__/index.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: HARNESS_HTML }),
    )
    await page.route('**/api/themes*', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ themes }),
      }),
    )
    await page.goto(`${base}/__diag__/index.html`)
    await page.waitForSelector('#picker button')
    await run(page, base)
  })
}

test.skipIf(!browserTestsEnabled)(
  [
    'given a theme picker with three or twelve registered themes',
    'when measuring the closed trigger',
    'it should keep the same footprint',
  ].join(', '),
  async () => {
    // given
    let twelveRect: { width: number; height: number } | undefined
    let threeRect: { width: number; height: number } | undefined

    // when
    await withPage(TWELVE_THEMES, async (page) => {
      twelveRect = await page.$eval('#picker button', (el) => {
        const rect = el.getBoundingClientRect()
        return { width: rect.width, height: rect.height }
      })
    })

    await withPage(BUILTIN_THEMES, async (page) => {
      threeRect = await page.$eval('#picker button', (el) => {
        const rect = el.getBoundingClientRect()
        return { width: rect.width, height: rect.height }
      })
    })

    // then
    expect(twelveRect).toEqual(threeRect)
  },
  20_000,
)

test.skipIf(!browserTestsEnabled)(
  [
    'given an open theme picker',
    'when choosing a theme row',
    'it should apply that theme, close the list, and return focus to the trigger',
  ].join(', '),
  async () => {
    // given
    await withPage(TWELVE_THEMES, async (page) => {
      // when, then
      await page.click('#picker button')
      await page.click('[role="option"]:has-text("Ocean")')

      const remaining = await page.$$eval(
        '[role="option"]',
        (options) => options.length,
      )
      expect(remaining).toBe(0)
      const choice = await page.evaluate(() =>
        document.documentElement.getAttribute('data-theme-choice'),
      )
      expect(choice).toBe('ocean')
      const focused = await page.evaluate(
        () =>
          document.activeElement === document.querySelector('#picker button'),
      )
      expect(focused).toBe(true)
    })
  },
  20_000,
)

test.skipIf(!browserTestsEnabled)(
  [
    'given an open theme picker with the default preference',
    'when pressing ArrowDown and ArrowUp',
    'it should move focus between options and wrap at both ends',
  ].join(', '),
  async () => {
    // given
    await withPage(TWELVE_THEMES, async (page) => {
      // when, then
      await page.click('#picker button')
      const current = await page.evaluate(() =>
        document.activeElement?.getAttribute('data-index'),
      )
      expect(current).toBe('0') // auto is the default stored preference

      await page.keyboard.press('ArrowDown')
      const afterDown = await page.evaluate(() =>
        document.activeElement?.getAttribute('data-index'),
      )
      expect(afterDown).toBe('1')

      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('ArrowUp')
      const wrapped = await page.evaluate(() =>
        document.activeElement?.getAttribute('data-index'),
      )
      expect(wrapped).toBe(String(TWELVE_THEMES.length - 1))
    })
  },
  20_000,
)
