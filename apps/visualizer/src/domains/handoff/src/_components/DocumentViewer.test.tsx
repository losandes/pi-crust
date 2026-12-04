import { expect, test } from 'bun:test'
import { act } from 'react'
import {
  button,
  click,
  element,
  mount,
  reply,
  serveApi,
  shows,
} from '@/lib/testing/component-fixture.test'
import type { TArtifact } from '../usecases/artifacts'
import { DocumentViewer } from './DocumentViewer'

const artifact = (path: string, title = ''): TArtifact => ({
  path: `context_handoff/${path}`,
  title,
  name: path,
  source: 'reported',
  activityRunId: 'build',
  agent: 'builder',
  summary: '',
  notes: '',
})

test(
  [
    'given a closed viewer and a recorded Markdown document',
    'when it opens and Escape is requested',
    'it should render safe content and notify its parent before closing',
  ].join(', '),
  async () => {
    // given
    const runId = 'viewer-markdown'
    await using api = await serveApi({
      [`GET /api/sessions/${runId}/handoff/plan.md`]: reply(
        '# Plan\n\nKeep the existing API.',
      ),
    })
    let closed = 0
    const props = {
      runId,
      workspace: 'fixture',
      onClose: () => {
        closed += 1
      },
    }
    await using view = await mount(
      <DocumentViewer {...props} artifact={undefined} />,
      api.url,
    )
    const dialog = element(view.container, 'dialog')
    expect(dialog.hasAttribute('open')).toBe(false)
    // when
    await view.render(
      <DocumentViewer {...props} artifact={artifact('plan.md', 'The plan')} />,
    )
    await shows(dialog, 'Keep the existing API.')
    const cancel = new Event('cancel', { bubbles: true, cancelable: true })
    await act(() => {
      dialog.dispatchEvent(cancel)
    })
    // then
    expect(cancel.defaultPrevented).toBe(true)
    expect(closed).toBe(1)
    expect(element(dialog, 'h1').textContent).toBe('Plan')
    expect(dialog.getAttribute('aria-label')).toBe('The plan')
    expect(element(dialog, 'a').getAttribute('href')).toBe(
      `/api/sessions/${runId}/handoff/plan.md?workspace=fixture`,
    )
    // when
    await view.render(<DocumentViewer {...props} artifact={undefined} />)
    // then
    expect(dialog.hasAttribute('open')).toBe(false)
  },
)

test(
  [
    'given a plain-text document and then an unreadable document',
    'when switching the viewer selection',
    'it should show literal text or the fetch failure and support both close controls',
  ].join(', '),
  async () => {
    // given
    const runId = 'viewer-text-error'
    await using api = await serveApi({
      [`GET /api/sessions/${runId}/handoff/result.txt`]:
        reply('<not-html> result'),
      [`GET /api/sessions/${runId}/handoff/missing.md`]: reply(
        { error: 'unavailable' },
        500,
      ),
    })
    let closed = 0
    const props = {
      runId,
      workspace: undefined,
      onClose: () => {
        closed += 1
      },
    }
    await using view = await mount(
      <DocumentViewer {...props} artifact={artifact('result.txt')} />,
      api.url,
    )
    // when
    await shows(view.container, '<not-html> result')
    // then
    expect(element(view.container, 'pre').textContent).toBe('<not-html> result')
    expect(element(view.container, 'dialog').getAttribute('aria-label')).toBe(
      'result.txt',
    )
    // when
    await click(button(view.container, 'close'))
    await click(element(view.container, '[aria-label="close this document"]'))
    await view.render(
      <DocumentViewer {...props} artifact={artifact('missing.md')} />,
    )
    // then
    await shows(view.container, 'GET context_handoff/missing.md → 500')
    expect(closed).toBe(2)
  },
)
