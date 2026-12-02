import { expect, test } from 'bun:test'
import { SKIP_INTEGRATION } from '../testing/integration'
import { alive, stoppableRun } from '../testing/stoppable-run-fixture.test'

const exitedWithinBound = async (exited: Promise<number>) =>
  Promise.race([
    exited.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5000)),
  ])

for (const scenario of [
  { name: 'SC1 mid-turn', first: 'hang', chain: 'first' },
  {
    name: 'SC2 between activities',
    first: 'write-then-complete',
    chain: 'first,second',
    task: 'before' as const,
  },
  {
    name: 'SC2 verification command',
    first: 'write-then-complete',
    chain: 'first,second',
    task: 'change' as const,
  },
  { name: 'SC4 descendant tree', first: 'spawn-tree', chain: 'first' },
]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${scenario.name}`,
      'when abort is requested',
      'it should exit within 5000 ms without leaving children or starting another activity',
    ].join(', '),
    async () => {
      // given
      using fixture = stoppableRun(scenario)
      await fixture.wait(
        () =>
          fixture
            .trace()
            ?.events.some((event) => event.type === 'agent_start') === true &&
          fixture.log('prompts.log').length === 1,
      )
      if (scenario.task) {
        await fixture.wait(
          () =>
            fixture
              .trace()
              ?.events.some(
                (event) =>
                  event.name === 'paths_touched' &&
                  event.payload_json?.includes('notes/first.txt'),
              ) === true,
        )
        await fixture.wait(() => fixture.log('tasks.log').length > 0)
        if (scenario.task === 'before')
          expect(
            fixture.trace()?.activityRuns.find((row) => row.name === 'first')
              ?.status,
          ).toBe('success')
      }
      if (scenario.first === 'spawn-tree') {
        await fixture.wait(() => fixture.log('pids.log').length === 2)
        expect(fixture.log('pids.log').every((pid) => alive(Number(pid)))).toBe(
          true,
        )
      }
      // when
      fixture.abort()
      const exited = await exitedWithinBound(fixture.exited)
      // then
      expect(exited).toBe(true)
      expect(fixture.log('prompts.log')).toEqual(['first'])
      expect(
        fixture.trace()?.events.filter((event) => event.type === 'agent_start'),
      ).toHaveLength(1)
      expect(
        fixture.trace()?.activityRuns.some((row) => row.name === 'second'),
      ).toBe(false)
      expect(
        [...fixture.log('pids.log'), ...fixture.log('tasks.log')].every(
          (pid) => !alive(Number(pid)),
        ),
      ).toBe(true)
    },
    30000,
  )
}
