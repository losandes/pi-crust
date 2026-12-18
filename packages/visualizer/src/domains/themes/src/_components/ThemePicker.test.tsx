import { expect, test } from 'bun:test'
import { act } from 'react'
import {
  click,
  element,
  mount,
  reply,
  serveApi,
} from '@/lib/testing/component-fixture.test'
import { THEME_STORAGE_KEY } from '../state/theme-store'
import { CUSTOM_STYLE_ID } from '../usecases/apply-custom-themes'
import { ThemePicker } from './ThemePicker'

const machineTheme = {
  name: 'ocean',
  label: 'Ocean',
  builtin: false,
  css: '[data-theme="ocean"] { --panel: rgb(18 52 86); }',
}
const themes = [
  { name: 'auto', label: 'Match the system', builtin: true, css: '' },
  { name: 'light', label: 'Light', builtin: true, css: '' },
  { name: 'dark', label: 'Dark', builtin: true, css: '' },
  { name: 'dracula', label: 'Dracula', builtin: true, css: '' },
  { name: 'high-contrast', label: 'High contrast', builtin: true, css: '' },
  machineTheme,
]
const settled = () =>
  act(() =>
    (
      window as unknown as import('happy-dom').Window
    ).happyDOM.waitUntilComplete(),
  )
const keyDown = (target: Element, key: string) =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    )
  })

test(
  [
    'given registered themes that include one this machine defines',
    'when the picker is opened',
    'it should offer one option per registered theme in registry order, each with its label and an icon, and put the machine theme styles on the page',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({ 'GET /api/themes': reply({ themes }) })
    await using view = await mount(<ThemePicker />, api.url)
    await settled()

    // when
    await click(element(view.container, 'button'))

    // then
    const options = Array.from(view.container.querySelectorAll('[role=option]'))
    expect(options.map((option) => option.textContent)).toEqual(
      themes.map((theme) => theme.label),
    )
    expect(
      options.map((option) => option.querySelectorAll('svg').length),
    ).toEqual(themes.map(() => 1))
    expect(options.at(-1)?.querySelector('.lucide-palette')).toBeTruthy()
    expect(document.getElementById(CUSTOM_STYLE_ID)?.textContent).toBe(
      machineTheme.css,
    )
  },
)

for (const { given, preference, label, icon, selectedIndex, should } of [
  {
    given: 'a registered theme',
    preference: 'high-contrast',
    label: 'High contrast',
    icon: 'contrast',
    selectedIndex: 4,
    should:
      'name that theme on the trigger with its icon, mark only its option as selected and focus it',
  },
  {
    given: 'a theme the registry does not list',
    preference: 'retired-theme',
    label: 'retired-theme',
    icon: 'palette',
    selectedIndex: -1,
    should:
      'show the stored name with the generic icon, mark no option as selected and focus the first option',
  },
]) {
  test(
    [
      `given a stored preference for ${given}`,
      'when the picker is opened',
      `it should ${should}`,
    ].join(', '),
    async () => {
      // given
      await using api = await serveApi({ 'GET /api/themes': reply({ themes }) })
      await using view = await mount(null, api.url)
      window.localStorage.setItem(THEME_STORAGE_KEY, preference)
      await view.render(<ThemePicker />)
      await settled()
      const trigger = element(view.container, 'button')
      expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
      expect(trigger.getAttribute('aria-expanded')).toBe('false')

      // when
      await click(trigger)

      // then
      expect(trigger.getAttribute('aria-label')).toContain(label)
      expect(trigger.querySelectorAll('svg')).toHaveLength(1)
      expect(trigger.querySelector(`.lucide-${icon}`)).toBeTruthy()
      expect(trigger.getAttribute('aria-expanded')).toBe('true')
      const list = element(view.container, '[role=listbox]')
      expect(list.getAttribute('aria-label')?.length).toBeGreaterThan(0)
      const options = Array.from(list.querySelectorAll('[role=option]'))
      const selected = options.filter(
        (option) => option.getAttribute('aria-selected') === 'true',
      )
      expect(selected).toEqual(
        selectedIndex === -1 ? [] : [options[selectedIndex]],
      )
      expect(document.activeElement).toBe(options[Math.max(selectedIndex, 0)])
    },
  )
}

test(
  [
    'given the closed picker',
    'when it is opened from the keyboard, focus is moved to another option and Enter is pressed',
    'it should choose that theme, close the list and return focus to the trigger',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({ 'GET /api/themes': reply({ themes }) })
    await using view = await mount(<ThemePicker />, api.url)
    await settled()
    const trigger = element(view.container, 'button')

    // when
    await keyDown(trigger, 'x')
    await keyDown(trigger, 'ArrowDown')
    const first = element(view.container, '[role=option]')
    await keyDown(first, 'x')
    await keyDown(first, 'ArrowDown')
    const next = element(view.container, '[role=option]:focus')
    expect(next).not.toBe(first)
    const chosenLabel = next.textContent ?? ''
    await keyDown(next, 'Enter')

    // then
    expect(trigger.getAttribute('aria-label')).toContain(chosenLabel)
    expect(view.container.querySelectorAll('[role=listbox]')).toHaveLength(0)
    expect(document.activeElement).toBe(trigger)
  },
)

test(
  [
    'given an open picker',
    'when Escape is pressed',
    'it should close the list, keep the current theme and return focus to the trigger',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({ 'GET /api/themes': reply({ themes }) })
    await using view = await mount(null, api.url)
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    await view.render(<ThemePicker />)
    await settled()
    const trigger = element(view.container, 'button')
    const name = trigger.getAttribute('aria-label')
    await click(trigger)

    // when
    await keyDown(element(view.container, '[role=option]:focus'), 'Escape')

    // then
    expect(view.container.querySelectorAll('[role=listbox]')).toHaveLength(0)
    expect(trigger.getAttribute('aria-label')).toBe(name)
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(document.activeElement).toBe(trigger)
  },
)

for (const { when, dismiss } of [
  {
    when: 'a pointer is pressed outside it',
    dismiss: (_trigger: HTMLElement) => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    },
  },
  {
    when: 'focus moves outside it',
    dismiss: (trigger: HTMLElement) => {
      trigger.dispatchEvent(
        new FocusEvent('focusout', {
          bubbles: true,
          relatedTarget: document.body,
        }),
      )
    },
  },
  {
    when: 'the trigger is clicked again',
    dismiss: (trigger: HTMLElement) => trigger.click(),
  },
]) {
  test(
    [
      'given an open picker',
      `when ${when}`,
      'it should close the list and keep the current theme',
    ].join(', '),
    async () => {
      // given
      await using api = await serveApi({ 'GET /api/themes': reply({ themes }) })
      await using view = await mount(null, api.url)
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')
      await view.render(<ThemePicker />)
      await settled()
      const trigger = element(view.container, 'button')
      const name = trigger.getAttribute('aria-label')
      await click(trigger)

      // when
      await act(() => dismiss(trigger))

      // then
      expect(view.container.querySelectorAll('[role=listbox]')).toHaveLength(0)
      expect(trigger.getAttribute('aria-label')).toBe(name)
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    },
  )
}

test(
  [
    'given an open picker',
    'when a pointer is pressed or focus moves inside it',
    'it should stay open',
  ].join(', '),
  async () => {
    // given
    await using api = await serveApi({ 'GET /api/themes': reply({ themes }) })
    await using view = await mount(<ThemePicker />, api.url)
    await settled()
    const trigger = element(view.container, 'button')
    await click(trigger)

    // when
    await act(() => {
      trigger.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })

    // then
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelectorAll('[role=listbox]')).toHaveLength(1)

    // when
    await act(() => {
      trigger.dispatchEvent(
        new FocusEvent('focusout', {
          bubbles: true,
          relatedTarget: element(view.container, '[role=option]'),
        }),
      )
    })

    // then
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(view.container.querySelectorAll('[role=listbox]')).toHaveLength(1)
  },
)
