import { expect, mock, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createDefaultLayout } from './default-layout'

const ThemePicker = () => <button type="button">theme fixture</button>

for (const { hash, label, current, runText, workspace } of [
  { hash: '#/', current: 'sessions' },
  { hash: '#/run1', current: 'run1', runText: 'run1' },
  { hash: '#/ada:run1', current: 'run1', runText: 'run1', workspace: 'ada' },
  {
    hash: '#/ada:run1',
    label: '~',
    current: '~ · run1',
    runText: '~ · run1',
    workspace: 'ada',
  },
  {
    hash: '#/ada:run1/act1',
    label: '~',
    current: 'act1',
    runText: '~ · run1',
    workspace: 'ada',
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
            workspace ? '#/ada:run1' : '#/run1',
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
