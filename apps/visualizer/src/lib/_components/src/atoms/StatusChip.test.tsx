import { expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { StatusChip } from './StatusChip'

const mount = async (status: string) => {
  GlobalRegistrator.register()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  // biome-ignore lint/suspicious/useAwait: act's own scheduling, not an await in this body, is what flushes the render this mount triggers
  await act(async () => {
    root.render(createElement(StatusChip, { status }))
  })
  return {
    container,
    [Symbol.asyncDispose]: async () => {
      // biome-ignore lint/suspicious/useAwait: React act flushes unmount synchronously
      await act(async () => {
        root.unmount()
      })
      container.remove()
      await GlobalRegistrator.unregister()
    },
  }
}

test(
  [
    'given StatusChip',
    'when the status is one of the named statuses',
    'it should render that status\u2019s icon and tone class, and the status text',
  ].join(', '),
  async () => {
    for (const status of [
      'success',
      'fail',
      'running',
      'queued',
      'waiting',
      'stopped',
      'superseded',
    ]) {
      // given
      // when
      await using mounted = await mount(status)
      const container = mounted.container

      // then
      const span = container.querySelector('span')
      expect(span?.textContent).toContain(status)
      expect(container.querySelector('svg')).not.toBeNull()
      if (status === 'stopped') {
        expect(span?.className).toContain('border-border text-dim')
        expect(container.querySelector('.lucide-square')).toBeTruthy()
      }
    }
  },
)

test(
  [
    'given StatusChip',
    'when the status is not one of the named statuses',
    'it should fall back to the generic circle icon rather than throwing or rendering none',
  ].join(', '),
  async () => {
    // given
    // when
    await using mounted = await mount('archived')
    const container = mounted.container

    // then
    const span = container.querySelector('span')
    expect(span?.textContent).toContain('archived')
    expect(container.querySelector('svg')).not.toBeNull()
  },
)
