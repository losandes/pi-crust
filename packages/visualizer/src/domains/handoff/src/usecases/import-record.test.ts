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

test(
  [
    'given recorded import provenance',
    'when parsing the import record',
    'it should group documents under their sources, omit unknown source kinds and list only created files',
  ].join(', '),
  () => {
    // given
    const envelopes = [importEnvelope()]
    // when
    const actual = importRecordOf(envelopes)
    // then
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
      actual?.sources[0]?.documents[0]?.versions.map((version) => version.used),
    ).toEqual([false, true])
    expect(actual?.sources[0]?.documents[0]?.appended).toEqual(['comment-3'])
    expect(actual?.files).toEqual([
      'identify.md',
      'steering.md',
      'imported-unattributed.md',
    ])
  },
)

const cases = [
  {
    name: 'an import envelope in the earlier single-source shape',
    envelopes: [importEnvelope({ source: {} })],
  },
  {
    name: 'an import envelope whose payload is not JSON',
    envelopes: [{ ...importEnvelope(), payload_json: '{' }],
  },
  {
    name: 'an import envelope that failed validation',
    envelopes: [{ ...importEnvelope(), valid: 0 }],
  },
  {
    name: 'a run with no envelopes',
    envelopes: [],
  },
  {
    name: 'a run whose only envelope has another output type',
    envelopes: [{ ...importEnvelope(), output_type: 'PlanOutput' }],
  },
]

for (const { name, envelopes } of cases) {
  test(
    [
      `given ${name}`,
      'when parsing import provenance',
      'it should report no import record',
    ].join(', '),
    () => {
      // given
      // when
      const actual = importRecordOf(envelopes)
      // then
      expect(actual).toBeUndefined()
    },
  )
}
