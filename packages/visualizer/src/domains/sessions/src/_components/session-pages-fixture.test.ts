import { expect } from 'bun:test'
import type { Page } from 'playwright'
import {
  phoneViewport,
  settleTransitions,
  type TViewportTier,
  viewportWidths,
  withSuitePage,
} from '@/lib/testing'

export const themes = [
  { name: 'dark', label: 'Dark', system: 'dark' },
  { name: 'light', label: 'Light', system: 'dark' },
  { name: 'auto-dark', label: 'Auto', system: 'dark' },
  { name: 'auto-light', label: 'Auto', system: 'light' },
  { name: 'registered', label: 'High contrast', system: 'dark' },
] as const

export const pageGeometry = async (page: Page) => {
  await settleTransitions(page)
  return page.evaluate(() => ({
    width: Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth,
    ),
    viewport: document.documentElement.clientWidth,
  }))
}

export const expectPageFits = async (page: Page, context: string) => {
  const geometry = await pageGeometry(page)
  expect(geometry.width, context).toBeLessThanOrEqual(geometry.viewport + 1)
}

export const createWithSessionPage =
  (suite: Parameters<typeof withSuitePage>[0]) =>
  (
    kind: 'dashboard' | 'trace',
    tier: TViewportTier,
    theme: (typeof themes)[number],
    check: (page: Page, context: string) => Promise<void>,
  ) =>
    withSuitePage(suite)(
      {
        viewport: { width: viewportWidths[tier], height: phoneViewport.height },
        colorScheme: theme.system,
        reducedMotion: 'reduce',
      },
      async (page, { server, base }) => {
        page.setDefaultTimeout(10_000)
        const fixture = kind === 'dashboard' ? 'sessions-list' : 'session-trace'
        const path = `/__whole-page-${kind}__/index.html`
        await page.route('**/api/**', (route) => route.abort())
        await page.route(`**${path}*`, async (route) =>
          route.fulfill({
            contentType: 'text/html',
            body: await server.transformIndexHtml(
              path,
              `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body><div id="app"></div><script type="module" src="/src/domains/sessions/src/_components/__fixtures__/${fixture}-harness.tsx"></script></body></html>`,
            ),
          }),
        )
        await page.goto(`${base}${path}?overflow`)
        if (kind === 'dashboard') {
          await page.waitForFunction(
            () =>
              document.querySelectorAll('main a[href*="dashboard-"]').length ===
              4,
          )
        } else {
          await page.locator('button[title^="build — running"]').waitFor()
          await page
            .getByRole('heading', { name: 'unexplained changes' })
            .waitFor()
        }
        await page.getByRole('button', { name: /^Theme:/ }).click()
        await page
          .getByRole('option', { name: theme.label, exact: true })
          .click()
        await page.evaluate(() => document.fonts.ready)
        await settleTransitions(page)
        const context = `${kind}, ${tier}, ${theme.name}`
        const applied = await page.evaluate(() => ({
          theme: document.documentElement.dataset.theme,
          border: getComputedStyle(document.documentElement)
            .getPropertyValue('--border-width')
            .trim(),
        }))
        expect(applied.theme, context).toBe(
          theme.name === 'registered'
            ? 'high-contrast'
            : theme.name.startsWith('auto-')
              ? theme.system
              : theme.name,
        )
        expect(applied.border, context).toBe(
          theme.name === 'registered' ? '2px' : '1px',
        )
        await check(page, context)
      },
    )

// Light represents every 1px-border theme and carries the longest such label;
// registered resolves to high-contrast, the only 2px-border theme and the
// longest label in the theme picker. Both run at every tier.
const everyTier = Object.keys(viewportWidths) as TViewportTier[]
export const cases = [
  ...everyTier.flatMap((tier) =>
    themes
      .filter(({ name }) => name === 'light' || name === 'registered')
      .map((theme) => ({ tier, theme })),
  ),
  ...themes
    .filter(({ name }) => name !== 'light' && name !== 'registered')
    .map((theme) => ({ tier: 'base' as const, theme })),
]
