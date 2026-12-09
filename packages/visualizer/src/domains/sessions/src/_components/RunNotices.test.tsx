import { expect, test } from 'bun:test'
import { hrefFor } from '@/lib/router'
import { mount } from '@/lib/testing/component-fixture.test'
import type { TRunNotice } from '../usecases/notices'
import { RunNotices } from './RunNotices'

for (const kind of [
  'empty',
  'note',
  'branched_from',
  'branched_to',
  'imported_from',
  'imported_by',
] as const) {
  test(
    [
      'given run notices',
      `when rendering ${kind}`,
      'it should show the recorded text and workspace scoped links',
    ].join(', '),
    async () => {
      // given
      const notices: readonly TRunNotice[] =
        kind === 'empty'
          ? []
          : kind === 'note'
            ? [{ kind, text: 'instruction', from: 'developer', at: '' }]
            : kind === 'branched_from' || kind === 'branched_to'
              ? [{ kind, runId: 'deadbeef', activity: 'plan', at: '' }]
              : [{ kind, runId: 'deadbeef' }]
      // when
      await using view = await mount(
        <RunNotices notices={notices} workspace="main" />,
      )
      // then
      if (kind === 'empty') expect(view.container.textContent).toBe('')
      else if (kind === 'note')
        expect(view.container.textContent).toContain('instruction')
      else {
        expect(view.container.textContent).toContain(kind.replace('_', ' '))
        expect(view.container.querySelector('a')?.getAttribute('href')).toBe(
          hrefFor('deadbeef', undefined, 'main'),
        )
      }
    },
  )
}
