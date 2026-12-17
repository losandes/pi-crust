import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { mount } from '@/lib/testing/component-fixture.test'
import { StatChip } from './StatChip'

test(
  [
    'given StatChip for kind "cost"',
    'when it is rendered',
    'it should format the value as money and carry the cost explanation as its title',
  ].join(', '),
  async () => {
    // given
    const props = { kind: 'cost', value: 1.5 } as const
    // when
    await using fixture = await mount(createElement(StatChip, props))
    const { container } = fixture

    // then
    const span = container.querySelector('span')
    expect(span?.getAttribute('title')).toContain('Cost')
    expect(container.textContent ?? '').toContain('$1.50')
  },
)

test(
  [
    'given StatChip for kind "runtime"',
    'when the value is undefined',
    'it should still render, formatting NaN rather than throwing',
  ].join(', '),
  async () => {
    // given
    const props = { kind: 'runtime', value: undefined } as const
    // when
    await using fixture = await mount(createElement(StatChip, props))
    const { container } = fixture

    // then
    expect(container.querySelector('span')).not.toBeNull()
  },
)

test(
  [
    'given StatChip for kind "tokens", "read" and "written"',
    'when each is rendered compact',
    'it should size its icon for the tighter compact layout and carry that kind\u2019s explanation',
  ].join(', '),
  async () => {
    for (const kind of ['tokens', 'read', 'written'] as const) {
      // given
      const props = { kind, value: 42, compact: true }
      // when
      await using fixture = await mount(createElement(StatChip, props))
      const { container } = fixture

      // then
      const span = container.querySelector('span')
      expect(span?.getAttribute('title') ?? '').toContain(
        kind === 'tokens' ? 'Tokens' : kind === 'read' ? 'Read' : 'Written',
      )
      const icon = container.querySelector('svg')
      expect(icon?.getAttribute('width')).toBe('17')
    }
  },
)
