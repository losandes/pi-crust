import { expect, test } from 'bun:test'
import type { TActivityContext, TRejection } from '../../../../lib/contracts'
import { fakeActivity, runWithTracer } from '../../../../testing/fake-activity'
import { contextFor, gateFixture, work } from './human-gate-fixture.test'
import { runActivities, runUnits } from './run-activities'

for (const kind of ['escalated', 'plan', 'acceptance', undefined] as const)
  for (const serialEntry of [false, true])
    test(
      [
        'given two serial activities',
        `when ${serialEntry ? 'runActivities' : 'runUnits'} carries ${kind}`,
        'it should give only the named non-acceptance activity its rejection',
      ].join(', '),
      async () => {
        // given
        using f = gateFixture()
        const run = runWithTracer(f.dir, f.run.cfg)
        run.tracer.sessionStart(run.runId, 'tester', 'test')
        let contexts: readonly TActivityContext[] = []
        const activities = ['build', 'verify'].map((name) => {
          const activity = fakeActivity(name, [
            { kind: 'accepted', envelope: work() },
          ])
          return {
            ...activity,
            execute: (
              ctx: TActivityContext,
              handle: Parameters<typeof activity.execute>[1],
            ) => {
              contexts = [...contexts, ctx]
              return activity.execute(ctx, handle)
            },
          }
        })
        const rejection: TRejection | undefined =
          kind === undefined
            ? undefined
            : {
                kind,
                activity: 'build',
                text: 'repair',
                from: 'alice',
                at: 'now',
              }
        const params = {
          run,
          start: contextFor(run),
          ...(rejection === undefined ? {} : { rejection }),
        }
        try {
          // when
          if (serialEntry) await runActivities({ ...params, activities })
          else
            await runUnits({
              ...params,
              units: activities.map((activity) => ({
                stage: activity.name,
                strategy: 'serial',
                activities: [activity],
                endsStage: true,
              })),
            })
          // then
          expect(contexts).toHaveLength(2)
          expect(contexts[0]?.rejection).toEqual(
            kind === 'escalated' || kind === 'plan' ? rejection : undefined,
          )
          expect(Object.hasOwn(contexts[1] ?? {}, 'rejection')).toBe(false)
          if (kind === 'acceptance' || kind === undefined)
            expect(Object.hasOwn(contexts[0] ?? {}, 'rejection')).toBe(false)
        } finally {
          run.tracer.close()
        }
      },
    )
