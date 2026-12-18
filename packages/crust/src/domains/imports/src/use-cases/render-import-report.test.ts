import { expect, test } from 'bun:test'
import { importOutputSchema } from '../../../../lib/contracts'
import { renderImportReport } from './render-import-report'

test(
  [
    'given a record holding every kind of source, document, comment and unattributed block',
    'when rendering the import report',
    "it should show each one's provenance and placement",
  ].join(', '),
  () => {
    // given
    const record = importOutputSchema.parse({
      status: 'success',
      sources: [
        {
          kind: 'github-issue',
          written: 'issue-written-amber',
          address: 'issue-address-birch',
          read_at: 'issue-read-cedar',
          updated_at: 'issue-update-dahlia',
        },
        {
          kind: 'document',
          written: 'document-written-elm',
          address: 'document-address-fern',
          read_at: 'document-read-ginkgo',
          sha256: 'document-digest-hazel',
          head: 'document-commit-iris',
          differs_from_head: true,
        },
        {
          kind: 'run',
          written: 'run-written-juniper',
          address: 'run-address-kelp',
          read_at: 'run-read-larch',
          run_id: 'run-id-maple',
        },
        {
          kind: 'pi-session',
          written: 'session-written-nettle',
          address: 'session-address-oak',
          read_at: 'session-read-pine',
          session_id: 'session-id-quince',
          sha256: 'session-digest-rose',
          forked_session_id: 'fork-id-spruce',
          forked_activity: 'fork-activity-thyme',
        },
      ],
      documents: [
        {
          activity: 'plan',
          document: 'handoff/umber.md',
          status: 'imported',
          address: 'text-origin-violet',
          versions: [
            {
              address: 'version-address-willow',
              posted_at: 'version-posted-xenia',
              used: true,
            },
          ],
          appended: [],
        },
        {
          activity: 'identify',
          document: 'handoff/yarrow.md',
          status: 'present',
          address: '',
          versions: [
            {
              address: 'version-address-zinnia',
              posted_at: 'version-posted-acacia',
              used: false,
            },
          ],
          appended: [],
        },
      ],
      comments: [
        {
          author: 'author-begonia',
          association: 'association-crocus',
          address: 'comment-address-dogwood',
          posted_at: 'comment-posted-echinacea',
          edited_at: 'comment-edited-freesia',
          placement: 'appended',
          documents: ['target/gardenia.md'],
          reason: '',
        },
        {
          author: 'author-hyacinth',
          association: 'association-ivy',
          address: 'comment-address-jasmine',
          posted_at: 'comment-posted-kalmia',
          edited_at: 'comment-edited-lilac',
          placement: 'unattributed',
          documents: [],
          reason: 'comment-reason-magnolia',
        },
      ],
      unattributed: [
        {
          label: 'block-label-narcissus',
          address: 'block-address-orchid',
          reason: 'unknown-label',
        },
        {
          label: '',
          address: 'block-address-peony',
          reason: 'outside-sections',
        },
      ],
    })
    // when
    const lines = renderImportReport(record)
    const actual = lines.join('\n')
    // then
    for (const sentinel of [
      'issue-written-amber',
      'issue-address-birch',
      'issue-read-cedar',
      'issue-update-dahlia',
      'document-written-elm',
      'document-address-fern',
      'document-read-ginkgo',
      'document-digest-hazel',
      'document-commit-iris',
      'run-written-juniper',
      'run-address-kelp',
      'run-read-larch',
      'run-id-maple',
      'session-written-nettle',
      'session-address-oak',
      'session-read-pine',
      'session-id-quince',
      'session-digest-rose',
      'fork-id-spruce',
      'fork-activity-thyme',
      'handoff/umber.md',
      'text-origin-violet',
      'version-address-willow',
      'version-posted-xenia',
      'handoff/yarrow.md',
      'version-address-zinnia',
      'version-posted-acacia',
      'author-begonia',
      'association-crocus',
      'comment-address-dogwood',
      'comment-posted-echinacea',
      'comment-edited-freesia',
      'target/gardenia.md',
      'author-hyacinth',
      'association-ivy',
      'comment-address-jasmine',
      'comment-posted-kalmia',
      'comment-edited-lilac',
      'comment-reason-magnolia',
      'block-label-narcissus',
      'block-address-orchid',
      'block-address-peony',
    ])
      expect(actual).toContain(sentinel)
    for (const document of record.documents) {
      const line = lines.find((line) => line.includes(document.document))
      expect(line).toContain(document.status)
      for (const version of document.versions) {
        const versionLine = lines.find((line) => line.includes(version.address))
        expect(versionLine).toContain('used')
        if (version.used) expect(versionLine).not.toContain('not used')
        else expect(versionLine).toContain('not used')
      }
    }
    for (const comment of record.comments) {
      const line = lines.find((line) => line.includes(comment.address))
      expect(line).toContain(comment.placement)
    }
    for (const block of record.unattributed) {
      const line = lines.find((line) => line.includes(block.address))
      expect(line).toContain(block.reason)
    }
    const documentSource = record.sources.find(
      (source) => source.kind === 'document',
    )
    const digestLine = lines.find((line) =>
      line.includes('document-digest-hazel'),
    )
    expect(digestLine).toContain(String(documentSource?.differs_from_head))
  },
)
