import { expect, test } from 'bun:test'
import { act } from 'react'
import { click, element, mount } from '@/lib/testing/component-fixture.test'
import type { TArtifact } from '../usecases/artifacts'
import { ArtifactList } from './ArtifactList'

const artifact = (source: TArtifact['source'], title = ''): TArtifact => ({
  source,
  title,
  path: `context_handoff/${source}.md`,
  name: `${source}.md`,
  activityRunId: 'build',
  agent: 'builder',
  summary: '',
  notes: '',
})

test(
  [
    'given reported, observed, missing and system documents',
    'when opening cards by mouse or keyboard',
    'it should open available documents but leave missing ones disabled',
  ].join(', '),
  async () => {
    // given
    const artifacts = [
      {
        ...artifact('reported', 'Reported plan'),
        summary: 'The recorded plan',
      },
      artifact('observed'),
      artifact('missing'),
      artifact('system'),
    ]
    let opened: readonly TArtifact[] = []
    await using view = await mount(
      <ArtifactList
        artifacts={artifacts}
        onOpen={(item) => {
          opened = [...opened, item]
        }}
      />,
    )
    const cards = Array.from(
      view.container.querySelectorAll<HTMLElement>('[role="button"]'),
    )
    const reported = element(view.container, '[role="button"]')
    const observed = cards.at(1)
    const missing = cards.at(2)
    if (!(observed && missing)) throw new Error('Missing fixture cards')
    // when
    await click(reported)
    await act(() => {
      observed.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
    })
    await act(() => {
      observed.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', bubbles: true }),
      )
    })
    await act(() => {
      observed.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })
    await click(missing)
    await act(() => {
      missing.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
    })
    // then
    expect(opened.map((item) => item.source)).toEqual([
      'reported',
      'observed',
      'observed',
    ])
    expect(missing.tabIndex).toBe(-1)
    expect(missing.getAttribute('aria-disabled')).toBe('true')
    for (const text of [
      'Reported plan',
      'The recorded plan',
      'observed.md',
      'system.md',
      'not reported by the activity',
      'reported but not found',
    ])
      expect(view.container.textContent).toContain(text)
    // when — selecting the path should not open the card at the end of a drag.
    const range = document.createRange()
    range.selectNodeContents(element(reported, '.font-mono'))
    window.getSelection()?.addRange(range)
    await click(reported)
    // then
    expect(opened).toHaveLength(3)
    window.getSelection()?.removeAllRanges()
  },
)

test(
  [
    'given no documents',
    'when listing artifacts',
    'it should show the empty state',
  ].join(', '),
  async () => {
    // given
    const artifacts: readonly TArtifact[] = []
    // when
    await using view = await mount(
      <ArtifactList artifacts={artifacts} onOpen={() => undefined} />,
    )
    // then
    expect(view.container.textContent).toBe('no documents')
  },
)
