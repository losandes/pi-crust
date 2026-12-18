import { afterAll, expect, test } from 'bun:test'
import type { Page } from 'playwright'
import {
  browserTestsEnabled,
  buildProductionCss,
  closeBrowserSuite,
  openBrowserSuite,
  phoneViewport,
  viewportWidths,
  withSuitePage,
} from '@/lib/testing'

const registeredTheme = {
  name: 'high-contrast',
  label: 'High contrast',
  builtin: true,
  css: '',
}
const themes = [
  { name: 'auto', label: 'Auto', builtin: true, css: '' },
  { name: 'light', label: 'Light', builtin: true, css: '' },
  { name: 'dark', label: 'Dark', builtin: true, css: '' },
  registeredTheme,
]

const HARNESS_HTML = `<!doctype html>
<html><body><div id="app"></div>
<script type="module">
import { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import '@fontsource/play/400.css'
import '@fontsource/play/700.css'
import '/src/style.css'
import DefaultLayout from '/src/layouts/default-layout.tsx'
import { applyTheme, storedTheme } from '/src/domains/themes/index.ts'
applyTheme(document.documentElement, storedTheme(window.localStorage), window.matchMedia)
flushSync(() => createRoot(document.getElementById('app')).render(
  h(DefaultLayout, undefined, h('p', undefined, 'Shell-only fixture'))))
</script></body></html>`

const productionCss = browserTestsEnabled ? await buildProductionCss() : ''

const suite = browserTestsEnabled ? await openBrowserSuite() : undefined
// shared-process: one browser and dev server per file; each test opens its own context
afterAll(() => closeBrowserSuite(suite), 30_000)

const withShell = (check: (page: Page) => Promise<void>) => {
  return withSuitePage(suite)(
    {
      viewport: {
        width: viewportWidths.xl,
        height: phoneViewport.height,
      },
      colorScheme: 'dark',
      reducedMotion: 'no-preference',
    },
    async (page, { server, base }) => {
      // This harness mounts only the chrome; no observe API or database runs.
      await page.route('**/api/**', (route) => route.abort())
      await page.route('**/api/health', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            poll_ms: 500,
            redact_paths: false,
            home_dir: '',
          }),
        }),
      )
      await page.route('**/api/themes*', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ themes }),
        }),
      )
      await page.route('**/__shell__/index.html', async (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: await server.transformIndexHtml(
            '/__shell__/index.html',
            HARNESS_HTML,
          ),
        }),
      )
      await page.goto(`${base}/__shell__/index.html`)
      await page.locator('header button').waitFor()
      await page
        .locator('style[data-vite-dev-id], link[rel="stylesheet"]')
        .evaluateAll((elements) => {
          for (const element of elements) element.remove()
        })
      expect(productionCss).not.toBe('')
      await page.addStyleTag({ content: productionCss })
      await page.evaluate(() => document.fonts.ready)
      await check(page)
    },
  )
}

// Neither hash routing nor workspace slugification imposes a length limit.
const longRun = '0123456789abcdef'.repeat(16)
const longWorkspace = 'long-repository-worktree-'.repeat(16)
const longActivity = `${longRun}_99_${'long-activity-name-'.repeat(16)}`
for (const tier of ['base', 'xl'] as const) {
  const width = viewportWidths[tier]
  test.skipIf(!browserTestsEnabled)(
    [
      `given the shell with long workspace, run and activity identifiers at the ${tier} tier`,
      'when the run and activity breadcrumbs render and the picker opens',
      'it should truncate the deepest segment without horizontal document overflow',
    ].join(', '),
    async () => {
      // given
      await withShell(async (page) => {
        await page.setViewportSize({
          width,
          height: phoneViewport.height,
        })
        for (const activity of ['', `/${longActivity}`]) {
          // when
          await page.goto(
            `${page.url().split('#')[0]}#/${longWorkspace}:${longRun}${activity}`,
          )
          await page.waitForFunction(
            (text) =>
              document.querySelector('nav > :last-child')?.textContent === text,
            activity === '' ? `${longWorkspace} · ${longRun}` : longActivity,
          )
          const readOverflow = () =>
            page.evaluate(() => ({
              document: document.documentElement.scrollWidth,
              viewport: window.innerWidth,
            }))
          const closed = await readOverflow()
          const deepest = await page
            .locator('nav > :last-child')
            .evaluate((element) => ({
              width: element.clientWidth,
              content: element.scrollWidth,
              ellipsis: getComputedStyle(element).textOverflow,
            }))
          await page.locator('header button').click()
          const open = await readOverflow()
          await page.keyboard.press('Escape')
          // then
          expect(
            closed.document,
            JSON.stringify({ tier, hasActivity: activity !== '', closed }),
          ).toBeLessThanOrEqual(closed.viewport + 1)
          expect(
            open.document,
            JSON.stringify({ tier, hasActivity: activity !== '', open }),
          ).toBeLessThanOrEqual(open.viewport + 1)
          expect(deepest.width).toBeGreaterThan(0)
          expect(deepest.content).toBeGreaterThan(deepest.width)
          expect(deepest.ellipsis).toBe('ellipsis')
        }
      })
    },
    30_000,
  )
}

for (const route of [
  { kind: 'run', suffix: '', current: `${longWorkspace} · ${longRun}` },
  { kind: 'activity', suffix: `/${longActivity}`, current: longActivity },
]) {
  test.skipIf(!browserTestsEnabled)(
    [
      `given a long ${route.kind} breadcrumb at the base tier`,
      'when the theme picker opens beside the breadcrumb',
      'it should keep the brand, live indicator and theme control visible without overlap or offscreen controls',
    ].join(', '),
    async () => {
      // given
      await withShell(async (page) => {
        await page.setViewportSize({
          width: viewportWidths.base,
          height: phoneViewport.height,
        })
        await page.goto(
          `${page.url().split('#')[0]}#/${longWorkspace}:${longRun}${route.suffix}`,
        )
        await page.waitForFunction(
          (label) =>
            document.querySelector('nav > :last-child')?.textContent === label,
          route.current,
        )
        const readChrome = () =>
          page
            .locator('header nav, header > div > span, header button')
            .evaluateAll((elements) => ({
              viewport: window.innerWidth,
              boxes: elements.map((element) => {
                const bounds = element.getBoundingClientRect()
                return {
                  tag: element.tagName,
                  left: bounds.left,
                  right: bounds.right,
                  top: bounds.top,
                  bottom: bounds.bottom,
                  width: bounds.width,
                  height: bounds.height,
                }
              }),
            }))
        const closed = await readChrome()

        // when
        await page.getByRole('button', { name: /^Theme:/ }).click()
        const opened = await readChrome()
        const liveIsVisible = await page
          .getByText('live', { exact: true })
          .isVisible()
        const brandIsVisible = await page
          .getByText('pi-crust', { exact: true })
          .isVisible()

        // then
        expect(
          liveIsVisible,
          'the live indicator must not be hidden to make the bar fit',
        ).toBe(true)
        expect(brandIsVisible).toBe(true)
        expect(
          await page.getByRole('img', { name: 'pi-crust logo' }).isVisible(),
        ).toBe(true)
        expect(await page.getByRole('listbox').isVisible()).toBe(true)
        expect(
          await page.locator('nav [aria-current="page"]').textContent(),
        ).toBe(route.current)
        for (const chrome of [closed, opened]) {
          expect(chrome.boxes).toHaveLength(3)
          for (const box of chrome.boxes) {
            expect(box.width, box.tag).toBeGreaterThan(0)
            expect(box.height, box.tag).toBeGreaterThan(0)
            expect(box.left, box.tag).toBeGreaterThanOrEqual(0)
            expect(box.right, box.tag).toBeLessThanOrEqual(chrome.viewport + 1)
          }
          const overlaps = chrome.boxes.flatMap((box, index, boxes) =>
            boxes
              .slice(index + 1)
              .flatMap((other) =>
                Math.min(box.right, other.right) -
                  Math.max(box.left, other.left) >
                  1 &&
                Math.min(box.bottom, other.bottom) -
                  Math.max(box.top, other.top) >
                  1
                  ? [[box.tag, other.tag]]
                  : [],
              ),
          )
          expect(
            overlaps,
            'breadcrumb and controls must not cover one another',
          ).toEqual([])
        }
      })
    },
    30_000,
  )
}

test.skipIf(!browserTestsEnabled)(
  [
    'given the mounted live indicator',
    'when its pulse is sampled at the start, middle and end of a cycle',
    'it should fade to 35% opacity and back every 1.6 seconds, easing in and out, without stopping',
  ].join(', '),
  async () => {
    // given
    await withShell(async (page) => {
      const dot = page.getByText('live', { exact: true }).locator('span')
      const readMotion = () =>
        dot.evaluate((element) => {
          const style = getComputedStyle(element)
          return {
            name: style.animationName,
            durationMs: Number.parseFloat(style.animationDuration) * 1000,
            easing: style.animationTimingFunction,
            iterations: style.animationIterationCount,
          }
        })
      // when
      const normal = await readMotion()
      const opacities = await dot.evaluate((element) => {
        const [animation] = element.getAnimations()
        const duration = animation?.effect?.getComputedTiming().duration
        if (!animation || typeof duration !== 'number') {
          throw new Error('Missing animation on the mounted live indicator')
        }
        animation.pause()
        try {
          return [0, 0.5, 1].map((progress) => {
            // biome-ignore lint/plugin/no-object-mutation: seeking a browser-owned Animation requires its currentTime setter.
            animation.currentTime = duration * progress
            return Number(getComputedStyle(element).opacity)
          })
        } finally {
          animation.play()
        }
      })

      // then
      expect(normal).toEqual({
        name: 'crust-pulse',
        durationMs: 1600,
        easing: 'ease-in-out',
        iterations: 'infinite',
      })
      expect(opacities).toEqual([1, 0.35, 1])
    })
  },
  30_000,
)
