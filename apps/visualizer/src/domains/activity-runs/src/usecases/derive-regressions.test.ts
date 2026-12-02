import { expect, test } from 'bun:test'
import type { ActivityRun, Envelope } from '../typedefs/activity-run'
import {
  deriveRegressions,
  regressionFor,
  regressionTitle,
  reviewRunIds,
  revisingRunAfter,
} from './derive-regressions'

const row = (id: string, name = id, seq = 1): ActivityRun => ({
  activity_run_id: id,
  run_id: 'run',
  name,
  seq,
  kind: 'agent',
  owner: '',
  description: '',
  status: 'success',
  error: '',
  started_at: `2026-01-01T00:00:${String(seq).padStart(2, '0')}Z`,
  ended_at: '',
})
const report = (
  id: string,
  payload: unknown,
  output_type = 'ReviewOutput',
): Envelope => ({
  envelope_id: id,
  activity_run_id: id,
  run_id: 'run',
  agent: '',
  output_type,
  payload_json: JSON.stringify(payload),
  valid: 1,
  created_at: '',
})

for (const status of [
  'success',
  'fail',
  'superseded',
  'running',
  'queued',
] as const) {
  test(
    [
      `given a ${status} Activity run`,
      'when looking up its choice',
      'it should replace only success',
    ].join(', '),
    () => {
      // given
      const choice = { rejected: true, to: '', because: '', blocking: ['own'] }
      const marks = new Map([['review', choice]])
      // when
      const actual = regressionFor(marks, { activity_run_id: 'review', status })
      // then
      expect(actual).toEqual(status === 'success' ? choice : undefined)
      expect(
        regressionFor(marks, { activity_run_id: 'absent', status }),
      ).toBeUndefined()
    },
  )
}

for (const { rejected, to, expected } of [
  {
    rejected: true,
    to: '',
    expected: 'review — chose to send the run back: did not approve',
  },
  {
    rejected: false,
    to: 'plan',
    expected: 'review — chose to send the run back to plan',
  },
  {
    rejected: true,
    to: 'plan',
    expected: 'review — chose to send the run back to plan: did not approve',
  },
]) {
  test(
    [
      `given rejected=${rejected} and destination ${to}`,
      'when building hover text',
      'it should describe the choice',
    ].join(', '),
    () => {
      // given
      const choice = { rejected, to }
      // when
      const actual = regressionTitle('review', choice)
      // then
      expect(actual).toBe(expected)
    },
  )
}

for (const { name, later, expected } of [
  {
    name: 'another review then revise-plan',
    later: [
      row('other', 'arbitrary-review-name', 2),
      row('revision', 'revise-plan', 3),
    ],
    expected: 'revise-plan',
  },
  { name: 'revise', later: [row('revision', 'revise', 2)], expected: 'revise' },
  {
    name: 'build',
    later: [row('build', 'build', 2), row('revision', 'revise', 3)],
    expected: undefined,
  },
  { name: 'no later run', later: [], expected: undefined },
  {
    name: 'unnamed next run',
    later: [{ ...row('unnamed', '', 2), name: null }],
    expected: undefined,
  },
]) {
  test(
    [
      `given a review followed by ${name}`,
      'when finding what answered it',
      'it should inspect the first later non-review',
    ].join(', '),
    () => {
      // given
      const review = row('review')
      const rows = [...later.toReversed(), review]
      // when
      const actual = revisingRunAfter(
        rows,
        new Set(['review', 'other']),
        review,
      )
      // then
      expect(actual).toBe(expected)
      expect(
        revisingRunAfter(rows, new Set(), { activity_run_id: 'absent' }),
      ).toBeUndefined()
    },
  )
}

test(
  [
    'given the 28 recorded Activity runs of d5588757',
    'when deriving their marks from reports',
    'it should mark exactly 4, 5, 8, 12, 16, 21 and 25',
  ].join(', '),
  () => {
    // given
    const names = [
      'request',
      'plan',
      'plan',
      'plan-comprehension',
      'plan-readiness',
      'revise-plan',
      'plan-comprehension',
      'plan-readiness',
      'revise-plan',
      'plan-comprehension',
      'plan-readiness',
      'build',
      'plan',
      'plan-comprehension',
      'plan-readiness',
      'build',
      'plan',
      'plan-comprehension',
      'plan-readiness',
      'build',
      'outcome-review',
      'code-review',
      'revise',
      'outcome-review',
      'code-review',
      'revise',
      'outcome-review',
      'code-review',
    ]
    const findings = new Map([
      [4, 3],
      [5, 6],
      [8, 2],
      [21, 5],
      [25, 1],
    ])
    const rows = names.map((name, index) => ({
      ...row(String(index + 1), name, index + 1),
      status: index === 1 ? ('superseded' as const) : ('success' as const),
    }))
    const envelopes = rows.map((one, index) => {
      const n = index + 1
      const review =
        one.name?.includes('comprehension') ||
        one.name?.includes('readiness') ||
        one.name?.endsWith('review')
      return report(
        one.activity_run_id,
        review
          ? {
              approved: !findings.has(n),
              blocking: Array.from(
                { length: findings.get(n) ?? 0 },
                (_, i) => `finding ${i}`,
              ),
            }
          : {
              regress_to: {
                activity: n === 12 || n === 16 ? 'plan' : '',
                because: 'recorded reason',
              },
            },
        review ? 'ReviewOutput' : 'BuildOutput',
      )
    })
    // when
    const marks = deriveRegressions(envelopes)
    const actual = rows
      .filter((one) => regressionFor(marks, one))
      .map((one) => one.seq)
    // then
    expect(actual).toEqual([4, 5, 8, 12, 16, 21, 25])
    expect(reviewRunIds(envelopes).size).toBe(16)
  },
)
