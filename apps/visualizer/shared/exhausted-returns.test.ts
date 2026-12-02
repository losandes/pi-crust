import { expect, test } from 'bun:test'
import {
  deriveExhaustedReturns,
  EXHAUSTED_RETURN_DESCRIPTION,
} from './exhausted-returns'
import type { TRegressions } from './regressions'
import type { ActivityRun, Event } from './types'

const at = (second: number) =>
  `2026-01-01T00:00:${String(second).padStart(2, '0')}Z`
const run = (
  id: string,
  name: string,
  second: number,
  patch: Partial<ActivityRun> = {},
): ActivityRun => ({
  activity_run_id: id,
  run_id: 'run',
  name,
  seq: second,
  kind: 'agent',
  owner: `${name}-owner`,
  description: '',
  status: 'success',
  error: null,
  started_at: at(second),
  ended_at: at(second + 1),
  ...patch,
})
const reason =
  'the junction requirement conflicts with the cache\nComplete reason'
const oldPayload = {
  from: 'build',
  reason: `asked to return to 'plan', which has no attempts left in this run: ${reason}. Another lap over a stage that has spent its budget is a disagreement no agent is going to settle on its own.`,
}
const event = (
  patch: Partial<Event> = {},
  payload: unknown = oldPayload,
): Event => ({
  rowid: 1,
  event_id: 'exhaustion',
  run_id: 'run',
  activity_run_id: null,
  parent_id: null,
  type: 'log',
  name: 'regression_exhausted',
  payload_json: JSON.stringify(payload),
  tokens: null,
  started_at: at(10),
  ended_at: null,
  ...patch,
})
const regression = (to = 'plan', because = reason) => ({
  rejected: false,
  to,
  because,
  blocking: [],
})
const choices: TRegressions = new Map([['build', regression()]])
const runs = [run('plan', 'plan', 1), run('build', 'build', 5)]

test(
  [
    'given a recorded exhausted return @SC1 @SC7',
    'when deriving its entry',
    'it should preserve the report and destination lane without a budget',
  ].join(', '),
  () => {
    // given
    const events = [event()]
    // when
    const actual = deriveExhaustedReturns(events, choices, runs)
    // then
    expect(actual).toEqual([
      {
        block: {
          activity_run_id: 'exhausted:exhaustion',
          run_id: 'run',
          seq: null,
          name: 'plan',
          kind: 'agent',
          owner: 'plan-owner',
          description: EXHAUSTED_RETURN_DESCRIPTION,
          status: 'fail',
          error: null,
          started_at: at(10),
          ended_at: null,
        },
        from: 'build',
        because: reason,
        budget: undefined,
      },
    ])
  },
)

for (const { label, payload, budget } of [
  {
    label: 'complete budget',
    payload: { attempts: 2, spent: ['first attempt', 'sent back'] },
    budget: { attempts: 2, spent: ['first attempt', 'sent back'] },
  },
  {
    label: 'mixed causes',
    payload: { attempts: 2, spent: ['first attempt', 3, false] },
    budget: { attempts: 2, spent: ['first attempt'] },
  },
  { label: 'missing causes', payload: { attempts: 2 }, budget: undefined },
  {
    label: 'non-number budget',
    payload: { attempts: '2', spent: [] },
    budget: undefined,
  },
  {
    label: 'non-array causes',
    payload: { attempts: 2, spent: 'first' },
    budget: undefined,
  },
]) {
  test(
    [
      `given ${label} @SC2`,
      'when deriving an exhausted return',
      'it should expose only a valid recorded budget',
    ].join(', '),
    () => {
      // given
      const events = [event({}, { ...oldPayload, ...payload })]
      // when
      const actual = deriveExhaustedReturns(events, choices, runs)
      // then
      expect(actual[0]?.budget).toEqual(budget)
    },
  )
}

for (const { label, row, activityRuns, regressions } of [
  { label: 'task return', row: event({}, { from: 'tasks:deliver' }) },
  { label: 'refused request', row: event({ name: 'regression_refused' }) },
  { label: 'honoured request', row: event({ name: 'regression' }) },
  { label: 'non-log event', row: event({ type: 'error' }) },
  { label: 'missing report', row: event(), regressions: new Map() },
  {
    label: 'empty destination',
    row: event(),
    regressions: new Map([['build', regression('')]]),
  },
  { label: 'missing asker', row: event(), activityRuns: [] },
  {
    label: 'invalid asker time',
    row: event(),
    activityRuns: [run('build', 'build', 5, { started_at: 'invalid' })],
  },
  { label: 'broken JSON', row: event({ payload_json: '{' }) },
  { label: 'absent JSON', row: event({ payload_json: null }) },
  { label: 'JSON scalar', row: event({}, 2) },
  { label: 'missing from', row: event({}, {}) },
  { label: 'empty from', row: event({}, { from: '' }) },
  { label: 'invalid event time', row: event({ started_at: 'invalid' }) },
  { label: 'missing event time', row: event({ started_at: null }) },
]) {
  test(
    [
      `given ${label} @SC8`,
      'when deriving exhausted returns',
      'it should return no entry without throwing',
    ].join(', '),
    () => {
      // given
      const events = [row]
      // when
      const actual = deriveExhaustedReturns(
        events,
        regressions ?? choices,
        activityRuns ?? runs,
      )
      // then
      expect(actual).toEqual([])
    },
  )
}

test(
  [
    'given repeated askers and equal start times @SC7',
    'when an exhaustion precedes another asker',
    'it should use the latest earlier start and greatest sequence',
  ].join(', '),
  () => {
    // given
    const activityRuns = [
      ...runs,
      run('later', 'build', 8),
      run('tie', 'build', 8, { seq: 9 }),
      run('future', 'build', 11),
    ]
    const regressions = new Map([
      ['build', regression('wrong')],
      ['later', regression('wrong')],
      ['tie', regression()],
      ['future', regression('wrong')],
    ])
    // when
    const actual = deriveExhaustedReturns([event()], regressions, activityRuns)
    // then
    expect(actual[0]?.block.name).toBe('plan')
  },
)

test(
  [
    'given no earlier destination @SC1 @SC3',
    'when deriving the block',
    'it should fall back to the code lane',
  ].join(', '),
  () => {
    // given
    const activityRuns = [run('build', 'build', 5)]
    // when
    const actual = deriveExhaustedReturns([event()], choices, activityRuns)
    // then
    expect(actual[0]?.block).toMatchObject({ kind: 'code', owner: 'pi-crust' })
  },
)

test(
  [
    'given a resumed d5588757-shaped run @SC6 @SC7',
    'when a later regression and successful plan follow exhaustion',
    'it should retain the failed entry between build and the resumed plan',
  ].join(', '),
  () => {
    // given
    const activityRuns = [
      ...runs,
      run('resumed', 'plan', 20, { owner: 'new-owner' }),
    ]
    // when
    const actual = deriveExhaustedReturns(
      [event({ name: 'regression', rowid: 2 }), event()],
      choices,
      activityRuns,
    )
    // then
    expect(actual).toHaveLength(1)
    expect(actual[0]?.block).toMatchObject({
      status: 'fail',
      owner: 'plan-owner',
      started_at: at(10),
    })
    expect(Date.parse(actual[0]?.block.started_at ?? '')).toBeGreaterThan(
      Date.parse(at(5)),
    )
    expect(Date.parse(actual[0]?.block.started_at ?? '')).toBeLessThan(
      Date.parse(at(20)),
    )
  },
)

test(
  [
    'given concurrent reviews like c739bd19 @SC1',
    'when exhaustion follows both',
    'it should place the failed plan after both reviews',
  ].join(', '),
  () => {
    // given
    const activityRuns = [
      runs[0] as ActivityRun,
      run('outcome', 'outcome-review', 5),
      run('code', 'code-review', 6),
    ]
    // when
    const actual = deriveExhaustedReturns(
      [event({}, { ...oldPayload, from: 'outcome-review' })],
      new Map([['outcome', regression()]]),
      activityRuns,
    )
    // then
    expect(actual).toHaveLength(1)
    expect(Date.parse(actual[0]?.block.started_at ?? '')).toBeGreaterThan(
      Date.parse(at(6)),
    )
  },
)

test(
  [
    'given two runs sharing activity names @SC1 @SC7',
    'when events arrive out of order',
    'it should match within each run and order by rowid',
  ].join(', '),
  () => {
    // given
    const activityRuns = [
      ...runs,
      run('other-plan', 'plan', 2, { run_id: 'other', owner: 'other-owner' }),
      run('other-build', 'build', 6, { run_id: 'other' }),
    ]
    const regressions = new Map([
      ...choices,
      ['other-build', regression('plan', 'other reason')],
    ])
    // when
    const actual = deriveExhaustedReturns(
      [
        event({ rowid: 2 }),
        event({ rowid: 1, run_id: 'other', event_id: 'other' }),
      ],
      regressions,
      activityRuns,
    )
    // then
    expect(
      actual.map((entry) => [
        entry.block.run_id,
        entry.block.owner,
        entry.because,
      ]),
    ).toEqual([
      ['other', 'other-owner', 'other reason'],
      ['run', 'plan-owner', reason],
    ])
  },
)
