import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import {
  createTracer,
  mutateSessionStopped,
} from '../../packages/crust/src/domains/trace'
import { SESSION_STATUSES } from '../../packages/visualizer/shared/types'

test(
  [
    'given every runtime session outcome',
    'when compared with the visualizer vocabulary',
    'it should name every stored status exactly once',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-statuses-'))
    const path = join(dir, 'crust.db')
    const tracer = createTracer(path, join(dir, 'events.jsonl'))
    try {
      for (const status of SESSION_STATUSES) {
        tracer.sessionStart(status, 'tester', 'fixture')
        if (status === 'waiting') tracer.sessionWaiting(status)
        if (status === 'success' || status === 'fail')
          tracer.sessionFinish(status, status === 'success')
        if (status === 'stopped') mutateSessionStopped(path)(status)
      }
      // when
      const db = openDatabase(path, { readonly: true })
      try {
        const stored = db
          .query<{ status: string }, []>('select status from sessions')
          .all()
          .map((row) => row.status)
        // then
        expect(stored.toSorted()).toEqual([...SESSION_STATUSES].toSorted())
      } finally {
        db.close()
      }
    } finally {
      tracer.close()
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
