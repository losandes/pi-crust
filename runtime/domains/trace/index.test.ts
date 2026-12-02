import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTracer, mutateSessionStopped, readRunState } from './index'

test(
  [
    'given a session through the public trace API',
    'when stopped',
    'it should read as stopped',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'crust-trace-stop-'))
    const path = join(root, 'crust.db')
    const tracer = createTracer(path, join(root, 'events.jsonl'))
    try {
      tracer.sessionStart('one', 'tester', 'fixture')
      // when
      mutateSessionStopped(path)('one')
      // then
      expect(readRunState(path, 'one')?.status).toBe('stopped')
    } finally {
      tracer.close()
      rmSync(root, { recursive: true, force: true })
    }
  },
)
