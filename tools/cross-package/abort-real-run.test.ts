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

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a real run',
    'when the server requests abort',
    'it should stop the process and return a verified verdict within ten seconds',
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
      await fixture.exited
      // then
      expect(Date.now() - start).toBeLessThan(10000)
      expect(alive(fixture.child.pid ?? 0)).toBe(false)
      expect(verdict.outcome).toBe('stopped')
    } finally {
      db.close()
    }
  },
  30000,
)
