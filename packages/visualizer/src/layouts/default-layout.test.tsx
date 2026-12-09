import { expect, mock, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ThemePicker as LiveThemePicker,
  THEME_STORAGE_KEY,
} from '@/domains/themes'
import { createDefaultLayout } from './default-layout'

const ThemePicker = () => <button type="button">theme fixture</button>

const withLivePicker = async (
  preference: string,
  check: (container: HTMLDivElement) => Promise<void>,
) => {
  GlobalRegistrator.register()
  window.location.assign('http://localhost/#/run1')
  window.localStorage.setItem(THEME_STORAGE_KEY, preference)
  const Layout = createDefaultLayout({
    useWorkspaceLabel: () => undefined,
    ThemePicker: LiveThemePicker,
  })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(() => root.render(<Layout>page fixture</Layout>))
    await check(container)
  } finally {
    await act(() => root.unmount())
    container.remove()
    await GlobalRegistrator.unregister()
  }
}

const triggerOf = (container: HTMLDivElement) => {
  const trigger = container.querySelector<HTMLButtonElement>(
    'button[aria-haspopup=listbox]',
  )
  if (!trigger) throw new Error('The shell must contain its theme picker')
  return trigger
}

const keyDown = (element: Element, key: string) =>
  element.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )

for (const { hash, label, current, runText, workspace } of [
  { hash: '#/', current: 'sessions' },
  { hash: '#/run1', current: 'run1', runText: 'run1' },
  { hash: '#/ada:run1', current: 'run1', runText: 'run1', workspace: 'ada' },
  {
    hash: '#/ada:run1',
    label: '~',
    current: 'run1',
    runText: 'run1',
    workspace: 'ada',
  },
  {
    hash: '#/ada:run1/act1',
    label: '~',
    current: 'act1',
    runText: 'run1',
    workspace: 'ada',
  },
  {
    hash: '#/tree-b:run1',
    label: 'tree-b',
    current: 'tree-b · run1',
    runText: 'tree-b · run1',
    workspace: 'tree-b',
  },
  {
    hash: '#/ada-2:run1',
    label: '~-2',
    current: '~-2 · run1',
    runText: '~-2 · run1',
    workspace: 'ada-2',
  },
]) {
  test(
    [
      `given layout route ${hash} and label ${label}`,
      'when mounting the chrome',
      'it should draw safe breadcrumbs and retain destinations and page content',
    ].join(', '),
    async () => {
      // given
      GlobalRegistrator.register()
      window.location.assign(`http://localhost/${hash}`)
      const useWorkspaceLabel = mock((_workspace: string | undefined) => label)
      const Layout = createDefaultLayout({ useWorkspaceLabel, ThemePicker })
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      try {
        // when
        await act(() =>
          root.render(
            <Layout>
              <p>page fixture</p>
            </Layout>,
          ),
        )
        // then
        expect(
          container.querySelector('[aria-current=page]')?.textContent,
        ).toBe(current)
        expect(container.querySelectorAll('[aria-current=page]')).toHaveLength(
          1,
        )
        expect(container.querySelector('header')?.textContent).not.toContain(
          'ada',
        )
        expect(container.querySelector('main')?.textContent).toBe(
          'page fixture',
        )
        expect(container.querySelector('button')?.textContent).toBe(
          'theme fixture',
        )
        expect(useWorkspaceLabel).toHaveBeenCalledWith(workspace)
        expect(container.querySelector('nav a')?.getAttribute('href')).toBe(
          '#/',
        )
        if (runText !== undefined) {
          const crumb = container.querySelectorAll('nav a')[1]
          expect(crumb?.textContent).toBe(runText)
          expect(crumb?.getAttribute('href')).toBe(
            workspace ? `#/${workspace}:run1` : '#/run1',
          )
        }
      } finally {
        await act(() => root.unmount())
        container.remove()
        await GlobalRegistrator.unregister()
      }
    },
  )
}

test(
  [
    'given the shell with its live theme picker',
    'when choosing themes by pointer and keyboard',
    'it should retain the picker interactions, persist the preference and return focus',
  ].join(', '),
  async () => {
    // given
    await withLivePicker('auto', async (container) => {
      const trigger = triggerOf(container)
      expect(trigger.getAttribute('aria-label')).toBe('Theme: Match the system')
      // when
      await act(() => trigger.click())
      // then
      expect(container.querySelectorAll('[role=option]')).toHaveLength(5)
      expect(document.activeElement?.textContent).toBe('Match the system')
      // when
      await act(() => keyDown(trigger, 'x'))
      await act(() => keyDown(document.activeElement ?? trigger, 'End'))
      // then
      expect(document.activeElement?.textContent).toBe('High contrast')
      // when
      await act(() => keyDown(document.activeElement ?? trigger, 'Home'))
      await act(() => keyDown(document.activeElement ?? trigger, 'ArrowDown'))
      await act(() => keyDown(document.activeElement ?? trigger, 'x'))
      await act(() => keyDown(document.activeElement ?? trigger, 'Enter'))
      // then
      expect(trigger.getAttribute('aria-label')).toBe('Theme: Light')
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
      expect(document.documentElement.getAttribute('data-theme')).toBe('light')
      expect(container.querySelector('[role=listbox]')).toBeNull()
      expect(document.activeElement).toBe(trigger)
      // when
      await act(() => keyDown(trigger, 'ArrowUp'))
      await act(() => keyDown(document.activeElement ?? trigger, 'Escape'))
      // then
      expect(container.querySelector('[role=listbox]')).toBeNull()
      expect(document.activeElement).toBe(trigger)
      // when
      await act(() => keyDown(trigger, 'ArrowDown'))
      const dark = container.querySelector<HTMLElement>(
        '[role=option][data-index="2"]',
      )
      await act(() => dark?.click())
      // then
      expect(trigger.getAttribute('aria-label')).toBe('Theme: Dark')
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
      expect(document.activeElement).toBe(trigger)
      // when
      await act(() => trigger.click())
      await act(() => trigger.click())
      // then
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
      expect(container.querySelector('main')?.textContent).toBe('page fixture')
    })
  },
)

test(
  [
    'given the shell with a stored theme not in the registry',
    'when opening and dismissing its picker',
    'it should show the fallback icon and retain the choice on outside pointer or focus changes',
  ].join(', '),
  async () => {
    // given
    await withLivePicker('retired-theme', async (container) => {
      const trigger = triggerOf(container)
      expect(trigger.getAttribute('aria-label')).toBe('Theme: retired-theme')
      expect(trigger.querySelector('.lucide-palette')).not.toBeNull()
      // when
      await act(() => trigger.click())
      await act(() =>
        trigger.dispatchEvent(new Event('pointerdown', { bubbles: true })),
      )
      // then
      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      expect(document.activeElement?.textContent).toBe('Match the system')
      // when
      await act(() =>
        trigger.dispatchEvent(
          new FocusEvent('focusout', {
            bubbles: true,
            relatedTarget: document.activeElement,
          }),
        ),
      )
      // then
      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      // when
      await act(() =>
        document.body.dispatchEvent(
          new Event('pointerdown', { bubbles: true }),
        ),
      )
      // then
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
      // when
      await act(() => trigger.click())
      await act(() =>
        trigger.dispatchEvent(
          new FocusEvent('focusout', {
            bubbles: true,
            relatedTarget: document.body,
          }),
        ),
      )
      // then
      expect(trigger.getAttribute('aria-expanded')).toBe('false')
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe(
        'retired-theme',
      )
    })
  },
)

test(
  [
    'given the shell following the system theme',
    'when the system changes before and after an explicit choice',
    'it should repaint Auto and preserve an explicitly chosen theme',
  ].join(', '),
  async () => {
    // given
    await withLivePicker('auto', async (container) => {
      const trigger = triggerOf(container)
      const browser = (window as unknown as import('happy-dom').Window).happyDOM
      const setSystemScheme = (scheme: 'light' | 'dark') => {
        // biome-ignore lint/plugin/no-object-mutation: happy-dom owns the browser settings; changing its device preference is the DOM adapter for a system appearance change.
        browser.settings.device.prefersColorScheme = scheme
        window.dispatchEvent(new Event('resize'))
      }
      // when
      await act(() => setSystemScheme('light'))
      // then
      expect(document.documentElement.getAttribute('data-theme')).toBe('light')
      expect(document.documentElement.getAttribute('data-theme-choice')).toBe(
        'auto',
      )
      // when
      await act(() => trigger.click())
      await act(() =>
        container
          .querySelector<HTMLElement>('[role=option][data-index="2"]')
          ?.click(),
      )
      await act(() => setSystemScheme('dark'))
      await act(() => setSystemScheme('light'))
      // then
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
      expect(document.documentElement.getAttribute('data-theme-choice')).toBe(
        'dark',
      )
      expect(trigger.getAttribute('aria-label')).toBe('Theme: Dark')
    })
  },
)
