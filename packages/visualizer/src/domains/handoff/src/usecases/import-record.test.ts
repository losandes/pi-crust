import { expect, test } from 'bun:test'
import type { Envelope } from '../typedefs/handoff'
import { importRecordOf } from './import-record'

export const importedPayload = {
  sources: [
    { kind: 'github-issue', address: 'issue', written: '#212', number: 212 },
    { kind: 'document', address: '/notes.md', sha256: 'digest' },
    { kind: 'run', address: 'deadbeef', run_id: 'deadbeef' },
    {
      kind: 'pi-session',
      address: '/source.jsonl',
      session_id: 'original',
      forked_session_id: 'branched',
      forked_activity: 'identify',
      sha256: 'sha',
    },
    { kind: 'future-source' },
  ],
  documents: [
    {
      source: 'issue',
      document: 'identify.md',
      status: 'imported',
      versions: [
        { address: 'comment-1', posted_at: 'then', used: false },
        { address: 'comment-2', posted_at: 'now', used: true },
      ],
      appended: ['comment-3'],
    },
    { source: '/notes.md', document: 'plan.md', status: 'present' },
    { source: 'deadbeef', document: 'steering.md', status: 'imported' },
  ],
  artifacts: [
    'identify.md',
    'plan.md',
    'steering.md',
    'imported-unattributed.md',
  ],
  unattributed_status: 'imported',
}
export const importEnvelope = (payload: unknown = importedPayload): Envelope =>
  ({
    valid: 1,
    output_type: 'ImportOutput',
    payload_json: JSON.stringify(payload),
  }) as Envelope
for (const mode of [
  'valid',
  'old',
  'invalid',
  'unvalidated',
  'empty',
  'different-type',
] as const) {
  test(
    [
      'given recorded import provenance',
      `when parsing ${mode}`,
      'it should group sources and expose only created files',
    ].join(', '),
    () => {
      // given
      const envelope = importEnvelope(
        mode === 'old' ? { source: {} } : importedPayload,
      )
      const envelopes =
        mode === 'empty'
          ? []
          : [
              {
                ...envelope,
                ...(mode === 'invalid' ? { payload_json: '{' } : {}),
                ...(mode === 'unvalidated' ? { valid: 0 } : {}),
                ...(mode === 'different-type'
                  ? { output_type: 'PlanOutput' }
                  : {}),
              },
            ]
      // when
      const actual = importRecordOf(envelopes)
      // then
      if (mode === 'valid') {
        expect(actual?.sources.map((source) => source.kind)).toEqual([
          'github-issue',
          'document',
          'run',
          'pi-session',
        ])
        expect(actual?.sources[3]).toMatchObject({
          sessionId: 'original',
          forkedSessionId: 'branched',
          forkedActivity: 'identify',
          sha256: 'sha',
          address: '/source.jsonl',
        })
        expect(
          actual?.sources[0]?.documents[0]?.versions.map(
            (version) => version.used,
          ),
        ).toEqual([false, true])
        expect(actual?.sources[0]?.documents[0]?.appended).toEqual([
          'comment-3',
        ])
        expect(actual?.files).toEqual([
          'identify.md',
          'steering.md',
          'imported-unattributed.md',
        ])
      } else expect(actual).toBeUndefined()
    },
  )
}
