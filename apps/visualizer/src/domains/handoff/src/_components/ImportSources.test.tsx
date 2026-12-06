import { expect, test } from 'bun:test'
import { hrefFor } from '@/lib/router'
import { mount } from '@/lib/testing/component-fixture.test'
import { ImportSources } from './ImportSources'

test(
  [
    'given issue document and run import provenance',
    'when rendered in a workspace',
    'it should show versions digests files and a scoped run link',
  ].join(', '),
  async () => {
    // given
    const base = {
      written: '',
      readAt: '',
      number: 0,
      sha256: '',
      runId: '',
      sessionId: '',
      forkedSessionId: '',
      forkedActivity: '',
      documents: [],
    }
    // when
    await using view = await mount(
      <ImportSources
        workspace="main"
        record={{
          sources: [
            {
              ...base,
              kind: 'github-issue',
              number: 212,
              address: 'issue',
              documents: [
                {
                  document: 'identify.md',
                  status: 'imported',
                  versions: [
                    { address: 'comment-1', postedAt: 'then', used: false },
                    { address: 'comment-2', postedAt: 'now', used: true },
                  ],
                  appended: ['comment-3'],
                },
              ],
            },
            {
              ...base,
              kind: 'document',
              address: '/notes.md',
              sha256: 'digest',
            },
            { ...base, kind: 'run', address: 'deadbeef', runId: 'deadbeef' },
            {
              ...base,
              kind: 'pi-session',
              address: '/source.jsonl',
              sessionId: 'original',
              forkedSessionId: 'branched',
              forkedActivity: 'identify',
              sha256: 'sha',
            },
          ],
          files: ['identify.md', 'steering.md', 'imported-unattributed.md'],
        }}
      />,
    )
    // then
    for (const text of [
      '#212',
      'not used',
      'comment-1',
      'used',
      'comment-2',
      'comment-3',
      '/notes.md',
      'digest',
      'deadbeef',
      'identify.md',
      'steering.md',
      'imported-unattributed.md',
    ])
      expect(view.container.textContent).toContain(text)
    expect(view.container.textContent).toContain(
      'pi conversation original: /source.jsonl — SHA-256 sha — branched into branched for identify',
    )
    expect(view.container.querySelector('a')?.getAttribute('href')).toBe(
      hrefFor('deadbeef', undefined, 'main'),
    )
  },
)
