import { expect, test } from 'bun:test'
import { activityRunParams } from '../../../../lib/contracts'
import { readRunState, type TWait } from '../../../trace'
import { gateFixture } from './human-gate-fixture.test'
import { rejectionFrom, rejectTarget, sendBackForReject } from './reject-run'

const revises = { activity: 'build', run: 'revise', reviews: ['review'] }
for (const kind of ['escalated', 'plan', 'acceptance', 'delivery', 'other'])
  for (const target of [undefined, revises])
    test(
      [
        'given a recorded wait',
        `when resolving ${kind} with target ${Boolean(target)}`,
        'it should identify only a supported revision and its last decision',
      ].join(', '),
      () => {
        // given
        const wait: TWait = {
          kind,
          activity: 'asker',
          detail: '',
          revises: target,
          decisions: [
            { decision: 'reject', text: 'repair', from: 'alice', at: 'now' },
          ],
        }
        const available =
          kind === 'escalated' ||
          kind === 'plan' ||
          (kind === 'acceptance' && target !== undefined)
        // when
        const actual = rejectTarget(wait)
        // then
        expect(actual).toEqual(
          available
            ? kind === 'acceptance'
              ? { activity: 'build', from: 'revise', keep: ['review'] }
              : { activity: 'asker', from: 'asker', keep: [] }
            : undefined,
        )
        expect(rejectionFrom(wait)).toEqual(
          available
            ? {
                kind,
                activity: kind === 'acceptance' ? 'revise' : 'asker',
                text: 'repair',
                from: 'alice',
                at: 'now',
              }
            : undefined,
        )
        expect(
          rejectionFrom({
            ...wait,
            decisions: [
              ...wait.decisions,
              { decision: 'approve', text: '', from: 'alice', at: 'later' },
            ],
          }),
        ).toBeUndefined()
        expect(rejectionFrom({ ...wait, decisions: [] })).toBeUndefined()
        expect(rejectionFrom(undefined)).toBeUndefined()
      },
    )

test(
  [
    'given successful revise, reviews and downstream work in a trace',
    'when rejecting the revision twice',
    'it should supersede standing work once while retaining the review group and history',
  ].join(', '),
  () => {
    // given
    using f = gateFixture()
    const { run } = f
    for (const [at, name] of ['build', 'revise', 'review', 'verify'].entries())
      run.tracer.activityRunUpsert({
        activity_run_id: `row-${name}`,
        run_id: run.runId,
        seq: at + 1,
        params: activityRunParams({
          name,
          kind: 'agent',
          owner: name,
          description: `Perform the ${name} work`,
        }),
        status: 'success',
        error: undefined,
        started_at: 'now',
        ended_at: 'now',
      })
    const reject = () =>
      sendBackForReject({ now: () => '2026-12-03T12:00:00Z' })({
        dbPath: run.tracer.dbPath,
        runId: run.runId,
        activityRuns:
          readRunState(run.tracer.dbPath, run.runId)?.activityRuns ?? [],
        target: { activity: 'build', from: 'revise', keep: ['review'] },
        note: 'repair',
      })
    // when
    const first = reject()
    const second = reject()
    // then
    expect(first).toEqual(['row-revise', 'row-verify'])
    expect(second).toEqual([])
    expect(
      readRunState(run.tracer.dbPath, run.runId)?.activityRuns.map((row) => [
        row.name,
        row.status,
      ]),
    ).toEqual([
      ['build', 'success'],
      ['revise', 'superseded'],
      ['review', 'success'],
      ['verify', 'superseded'],
    ])
    expect(run.tracer.eventsNamed(run.runId, 'steer revise')).toHaveLength(1)
  },
)
