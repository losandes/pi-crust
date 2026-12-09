import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import { activityRunParams } from '../../../../lib/contracts'
import {
  mutateSessionStopped,
  STOPPED_ACTIVITY_REASON,
} from './mutate-session-stopped'
import { createTracer } from './trace-db'

test(
  [
    'given two runs with open activity and process rows',
    'when one run is stopped',
    'it should close only that run and preserve existing errors and times',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-stop-record-'))
    const path = join(root, 'crust.db')
    const tracer = createTracer(path, join(root, 'events.jsonl'))
    try {
      for (const id of ['one', 'two']) {
        tracer.sessionStart(id, 'tester', 'fixture')
        tracer.processStart(id, 'run', '', 42, 'fixture')
        for (const name of ['open', 'error', 'done'])
          tracer.activityRunUpsert({
            activity_run_id: `${id}-${name}`,
            run_id: id,
            seq: name === 'open' ? 1 : name === 'error' ? 2 : 3,
            params: activityRunParams({
              name,
              kind: 'agent',
              owner: name,
              description: 'Exercise stopped records',
            }),
            status: name === 'done' ? 'success' : 'running',
            error: name === 'error' ? 'existing' : undefined,
            started_at: '2026-01-01',
            ended_at: name === 'error' ? '2026-01-02' : undefined,
          })
      }
      // when
      mutateSessionStopped(path)('one')
      const db = openDatabase(path, { readonly: true })
      try {
        // then
        expect(
          db
            .query('select status, ended_at from sessions where run_id = ?')
            .get('one'),
        ).toMatchObject({ status: 'stopped', ended_at: expect.any(String) })
        expect(
          db.query('select status from sessions where run_id = ?').get('two'),
        ).toEqual({ status: 'running' })
        expect(
          db
            .query('select ended_at from processes where run_id = ?')
            .get('one'),
        ).toMatchObject({ ended_at: expect.any(String) })
        expect(
          db
            .query(
              'select error, status from activity_runs where activity_run_id = ?',
            )
            .get('one-open'),
        ).toEqual({ error: STOPPED_ACTIVITY_REASON, status: 'fail' })
        expect(
          db
            .query(
              'select error, ended_at from activity_runs where activity_run_id = ?',
            )
            .get('one-error'),
        ).toEqual({ error: 'existing', ended_at: '2026-01-02' })
        expect(
          db
            .query('select status from activity_runs where activity_run_id = ?')
            .get('one-done'),
        ).toEqual({ status: 'success' })
        expect(
          db
            .query('select status from activity_runs where activity_run_id = ?')
            .get('two-open'),
        ).toEqual({ status: 'running' })
      } finally {
        db.close()
      }
    } finally {
      tracer.close()
      rmSync(root, { recursive: true, force: true })
    }
  },
)
