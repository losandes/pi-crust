import { expect, test } from 'bun:test'
import { act, createElement } from 'react'
import { click, element, mount } from '@/lib/testing/component-fixture.test'
import { THEME_STORAGE_KEY } from '../state/theme-store'
import { useTheme } from './use-theme'

const Probe = () => {
  const [theme, choose] = useTheme()
  return createElement(
    'button',
    { type: 'button', onClick: () => choose('dark') },
    theme,
  )
}

const changeSystemAppearance = () => {
  const browser = (window as unknown as import('happy-dom').Window).happyDOM
  // biome-ignore lint/plugin/no-object-mutation: happy-dom owns the browser settings; changing its device preference is the DOM adapter for a system appearance change.
  browser.settings.device.prefersColorScheme = 'light'
  window.dispatchEvent(new Event('resize'))
}

test(
  [
    'given a stored theme preference',
    'when the theme hook mounts',
    'it should start from the stored preference',
  ].join(', '),
  async () => {
    // given
    await using view = await mount(null)
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dracula')

    // when
    await view.render(createElement(Probe))

    // then
    expect(element(view.container, 'button').textContent).toBe('dracula')
  },
)

test(
  [
    'given a mounted theme hook',
    'when a theme is chosen',
    'it should report the choice, remember it and put it on the document',
  ].join(', '),
  async () => {
    // given
    await using view = await mount(createElement(Probe))
    const control = element(view.container, 'button')

    // when
    await click(control)

    // then
    expect(control.textContent).toBe('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme-choice')).toBe(
      'dark',
    )
  },
)

test(
  [
    'given a preference that follows the system',
    'when the system appearance changes',
    'it should repaint the document with the system theme and keep the choice as auto',
  ].join(', '),
  async () => {
    // given
    await using view = await mount(createElement(Probe))

    // when
    await act(changeSystemAppearance)

    // then
    expect(element(view.container, 'button').textContent).toBe('auto')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.documentElement.getAttribute('data-theme-choice')).toBe(
      'auto',
    )
  },
)

test(
  [
    'given a theme chosen explicitly',
    'when the system appearance changes',
    'it should leave the chosen theme on the document',
  ].join(', '),
  async () => {
    // given
    await using view = await mount(createElement(Probe))
    const control = element(view.container, 'button')
    expect(control.textContent).toBe('auto')
    await click(control)

    // when
    await act(changeSystemAppearance)

    // then
    expect(control.textContent).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.documentElement.getAttribute('data-theme-choice')).toBe(
      'dark',
    )
  },
)
