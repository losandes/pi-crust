import { expect, test } from 'bun:test'
import { deriveRegressions, reviewRunIds } from './regressions'
import type { Envelope } from './types'

const envelope = (
  payload: unknown,
  patch: Partial<Envelope> = {},
): Envelope => ({
  envelope_id: 'e',
  run_id: 'run',
  activity_run_id: 'review',
  agent: '',
  output_type: 'ReviewOutput',
  payload_json: JSON.stringify(payload),
  valid: 1,
  created_at: '',
  ...patch,
})

for (const { name, rows, expected } of [
  {
    name: 'rejection with complete findings',
    rows: [
      envelope({
        approved: false,
        blocking: ['first\nfull finding', 'second'],
      }),
    ],
    expected: {
      rejected: true,
      to: '',
      because: '',
      blocking: ['first\nfull finding', 'second'],
    },
  },
  {
    name: 'approval',
    rows: [envelope({ approved: true })],
    expected: undefined,
  },
  {
    name: 'build without verdict',
    rows: [envelope({}, { output_type: 'BuildOutput' })],
    expected: undefined,
  },
  {
    name: 'build return',
    rows: [
      envelope(
        { regress_to: { activity: 'plan', because: 'reason' } },
        { output_type: 'BuildOutput' },
      ),
    ],
    expected: { rejected: false, to: 'plan', because: 'reason', blocking: [] },
  },
  {
    name: 'empty destination',
    rows: [
      envelope(
        { regress_to: { activity: '' } },
        { output_type: 'BuildOutput' },
      ),
    ],
    expected: undefined,
  },
  {
    name: 'rejection and return',
    rows: [
      envelope({
        approved: false,
        blocking: ['own'],
        regress_to: { activity: 'plan', because: 'reason' },
      }),
    ],
    expected: {
      rejected: true,
      to: 'plan',
      because: 'reason',
      blocking: ['own'],
    },
  },
  {
    name: 'invalid retry after rejection',
    rows: [
      envelope({ approved: false }),
      envelope({ approved: true }, { valid: 0 }),
    ],
    expected: { rejected: true, to: '', because: '', blocking: [] },
  },
  {
    name: 'last valid report in array order despite timestamps',
    rows: [
      envelope({ approved: false }, { created_at: 'later' }),
      envelope({ approved: true }, { created_at: 'earlier' }),
    ],
    expected: undefined,
  },
  {
    name: 'JSON null',
    rows: [envelope(undefined, { payload_json: 'null' })],
    expected: undefined,
  },
  {
    name: 'broken JSON',
    rows: [envelope({}, { payload_json: '{' })],
    expected: undefined,
  },
  {
    name: 'absent payload',
    rows: [envelope({}, { payload_json: null })],
    expected: undefined,
  },
  {
    name: 'missing id',
    rows: [envelope({}, { activity_run_id: null })],
    expected: undefined,
  },
  {
    name: 'empty id',
    rows: [envelope({}, { activity_run_id: '' })],
    expected: undefined,
  },
  {
    name: 'non-array findings and non-string reason',
    rows: [
      envelope({
        blocking: 'wrong',
        regress_to: { activity: 'plan', because: 4 },
      }),
    ],
    expected: { rejected: true, to: 'plan', because: '', blocking: [] },
  },
  {
    name: 'mixed findings',
    rows: [
      envelope({ blocking: [1, 'keep', false], regress_to: { activity: 3 } }),
    ],
    expected: { rejected: true, to: '', because: '', blocking: ['keep'] },
  },
  {
    name: 'malformed last valid report',
    rows: [envelope({ approved: false }), envelope([], {})],
    expected: undefined,
  },
]) {
  test(
    [
      `given ${name}`,
      'when deriving report choices',
      'it should use the deciding report only',
    ].join(', '),
    () => {
      // given
      const input = rows
      // when
      const actual = deriveRegressions(input)
      // then
      expect(actual.get('review')).toEqual(expected)
      expect(actual.size).toBe(expected ? 1 : 0)
    },
  )
}

test(
  [
    'given approving and rejecting reviews beside a build',
    'when finding review ids',
    'it should use the deciding recorded kind',
  ].join(', '),
  () => {
    // given
    const rows = [
      envelope({ approved: true }),
      envelope({}, { activity_run_id: 'other' }),
      envelope({}, { activity_run_id: 'build', output_type: 'BuildOutput' }),
      envelope({}, { activity_run_id: 'changed' }),
      envelope({}, { activity_run_id: 'changed', output_type: 'BuildOutput' }),
    ]
    // when
    const actual = reviewRunIds(rows)
    // then
    expect([...actual]).toEqual(['review', 'other'])
  },
)
