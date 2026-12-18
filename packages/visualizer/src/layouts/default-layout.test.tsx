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
    'given the chrome showing an activity of a run in a workspace',
    'when the route changes to the run and then to the session list',
    'it should move the single current-page marker to the displayed page and keep the page content',
  ].join(', '),
  async () => {
    // given
    GlobalRegistrator.register()
    window.location.assign('http://localhost/#/ada:run1/act1')
    const Layout = createDefaultLayout({
      useWorkspaceLabel: () => '~',
      ThemePicker,
    })
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(() => root.render(<Layout>page fixture</Layout>))

      // then
      const activity = container.querySelector('[aria-current="page"]')
      expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(
        1,
      )
      expect(activity?.tagName).not.toBe('A')
      expect(activity?.textContent).toBe('act1')
      expect(container.querySelector('main')?.textContent).toBe('page fixture')

      for (const hash of ['#/ada:run1', '#/']) {
        // when
        // biome-ignore lint/suspicious/useAwait: act's own scheduling flushes the re-render the hashchange subscription triggers, not an await in this body
        await act(async () => {
          // biome-ignore lint/plugin/no-object-mutation: location.hash is the external seam this test drives; this is the adapter that owns the assignment
          window.location.hash = hash
          window.dispatchEvent(new Event('hashchange'))
        })

        // then
        expect(
          container.querySelectorAll('[aria-current="page"]'),
        ).toHaveLength(1)
        expect(container.querySelector('[aria-current="page"]')).toBe(
          container.querySelector(`a[href="${hash}"]`),
        )
        expect(container.querySelector('main')?.textContent).toBe(
          'page fixture',
        )
      }
    } finally {
      await act(() => root.unmount())
      container.remove()
      await GlobalRegistrator.unregister()
    }
  },
)
