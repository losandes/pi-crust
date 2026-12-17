import { expect, test } from 'bun:test'
import { Activity } from 'lucide-react'
import { act, createElement } from 'react'
import { mount } from '@/lib/testing/component-fixture.test'
import { DetailSection } from './DetailSection'

test(
  [
    'given DetailSection, closed, with no icon and no count',
    'when it is rendered',
    'it should show the collapsed chevron, the title, no icon, no count, and no body',
  ].join(', '),
  async () => {
    // given
    const props = {
      title: 'Context',
      open: false,
      onToggle: () => {},
    }
    // when
    await using fixture = await mount(
      createElement(
        DetailSection,
        props,
        createElement('p', undefined, 'body content'),
      ),
    )
    const { container } = fixture

    // then
    expect(container.textContent).toContain('\u25b8')
    expect(container.textContent).toContain('Context')
    expect(container.querySelector('svg')).toBeNull()
    expect(container.textContent).not.toContain('body content')
  },
)

test(
  [
    'given DetailSection, open, with an icon and a count',
    'when it is rendered and the header is clicked',
    'it should show the expanded chevron, the icon, the count, the body, and call onToggle on click',
  ].join(', '),
  async () => {
    // given
    let toggled = 0
    const props = {
      title: 'Warnings',
      icon: Activity,
      count: 3,
      open: true,
      onToggle: () => {
        toggled += 1
      },
    }
    // when
    await using fixture = await mount(
      createElement(
        DetailSection,
        props,
        createElement('p', undefined, 'body content'),
      ),
    )
    const { container } = fixture

    // then — rendered state
    expect(container.textContent).toContain('\u25be')
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.textContent).toContain('(3)')
    expect(container.textContent).toContain('body content')

    // when
    // biome-ignore lint/suspicious/useAwait: act's own scheduling flushes the state this click would trigger in a real consumer, not an await in this body
    await act(async () => {
      container.querySelector('button')?.click()
    })

    // then
    expect(toggled).toBe(1)
  },
)
