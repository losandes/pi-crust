import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activityRunParams } from '../../../../lib/contracts'
import { createTracer, readRunState } from '../../../trace'
import { carriedFrom } from '../use-cases/imported-run'
import { runSourcePorts } from './run-source'

for (const mode of ['read', 'unknown', 'seed', 'fail'] as const) {
  test(
    [
      'given a scratch source run',
      `when its run-source port handles ${mode}`,
      'it should list sorted documents or settle its seed result',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-run-source-'))
      const store = {
        dbPath: join(root, 'crust.db'),
        sessionsDir: join(root, 'sessions'),
      }
      const sourceDir = join(store.sessionsDir, 'deadbeef')
      const destination = join(store.sessionsDir, 'cafebabe')
      const handoff = join(sourceDir, 'context_handoff')
      mkdirSync(join(handoff, 'nested'), { recursive: true })
      writeFileSync(join(handoff, 'z.md'), 'z bytes')
      writeFileSync(join(handoff, 'nested/a.md'), 'a bytes')
      const tracer = createTracer(store.dbPath, join(sourceDir, 'events.jsonl'))
      tracer.sessionStart('deadbeef', 'tester', 'ship')
      tracer.sessionStart('cafebabe', 'tester', 'ship')
      tracer.activityRunUpsert({
        activity_run_id: 'plan',
        run_id: 'deadbeef',
        seq: 1,
        params: activityRunParams({
          name: 'plan',
          kind: 'agent',
          owner: 'plan',
          description: 'Plan the requested work',
        }),
        status: 'success',
        error: undefined,
        started_at: undefined,
        ended_at: undefined,
      })
      tracer.close()
      const carry = carriedFrom(
        readRunState(store.dbPath, 'deadbeef')?.activityRuns ?? [],
      )
      const ports = runSourcePorts({
        store,
        carry,
        ownerActivityRunId: 'import',
        now: () => 'now',
        run: {
          runId: 'cafebabe',
          sessionDir: destination,
          contextHandoffDir: join(destination, 'context_handoff'),
          nextSeq: () => {
            if (mode === 'fail') throw new Error('sequence')
            return 10
          },
        },
      })
      try {
        // when
        const result =
          mode === 'read' || mode === 'unknown'
            ? ports.run(mode === 'unknown' ? '00000000' : 'deadbeef')
            : ports.seedRun('deadbeef')
        // then
        if (mode === 'read')
          expect(result).toEqual({
            status: 'ok',
            data: {
              run_id: 'deadbeef',
              files: ['nested/a.md', 'z.md'],
              carried: ['plan'],
            },
          })
        if (mode === 'unknown' || mode === 'fail') {
          expect(result.status).toBe('error')
          if (result.status === 'error')
            expect(result.error.message).toContain(
              mode === 'unknown'
                ? 'no run 00000000 in the trace database'
                : 'could not seed run cafebabe from deadbeef',
            )
        }
        if (mode === 'seed') {
          expect(result.status).toBe('ok')
          expect(
            readFileSync(join(destination, 'context_handoff/z.md'), 'utf8'),
          ).toBe('z bytes')
          expect(readRunState(store.dbPath, 'cafebabe')?.completed).toEqual([
            'plan',
          ])
        }
        if (mode === 'fail') {
          expect(existsSync(join(destination, 'context_handoff/z.md'))).toBe(
            false,
          )
          expect(existsSync(destination)).toBe(false)
        }
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
