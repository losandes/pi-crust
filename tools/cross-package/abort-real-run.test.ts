import { expect, test } from 'bun:test'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import {
  alive,
  stoppableRun,
} from '../../packages/crust/src/testing/stoppable-run-fixture.test'
import {
  abortRun,
  liveAbortPorts,
} from '../../packages/visualizer/server/abort'
import { PiCrustDb } from '../../packages/visualizer/server/db'

for (const repeat of [false, true]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given a real run and repeated abort ${repeat}`,
      'when the server requests abort',
      'it should return a verified verdict within ten seconds',
    ].join(', '),
    async () => {
      // given
      using fixture = stoppableRun()
      await fixture.wait(() => fixture.log('prompts.log').length === 1)
      const db = new PiCrustDb(fixture.dbPath)
      try {
        const abort = abortRun(liveAbortPorts(db, undefined, fixture.env))
        const start = Date.now()
        // when
        const verdict = await abort(fixture.runId, 'tester')
        expect(verdict).toMatchObject({ outcome: 'stopped' })
        await fixture.exited
        const result = repeat ? await abort(fixture.runId, 'tester') : verdict
        // then
        expect(Date.now() - start).toBeLessThan(10000)
        expect(alive(fixture.child.pid ?? 0)).toBe(false)
        expect(verdict.outcome).toBe('stopped')
        if (repeat) {
          expect(result).toMatchObject({
            outcome: 'not_effective',
            reason: 'the run is not running — its status is stopped',
          })
          expect(
            fixture
              .trace()
              ?.events.filter((row) => row.name === 'abort_not_effective'),
          ).toHaveLength(1)
        }
      } finally {
        db.close()
      }
    },
    30000,
  )
}
