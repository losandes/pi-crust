import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import {
  INVOCATION_FILENAME,
  recordedInvocation,
  resumeRecordedRun,
} from './index'

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a current invocation',
    'when resumed through public engine exports with a fixture entry',
    'it should return the fixture process status',
  ].join(', '),
  async () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'public-resume-'))
    const dir = join(root, 'abc')
    mkdirSync(dir)
    const entry = join(root, 'fixture.ts')
    writeFileSync(entry, 'process.exitCode=7')
    writeFileSync(
      join(dir, INVOCATION_FILENAME),
      JSON.stringify({ command: 'run', argv: ['two words'], cwd: root }),
    )
    try {
      // when
      const actual = resumeRecordedRun(dir, 'attached', entry)
      // then
      expect(recordedInvocation(dir).kind).toBe('recorded')
      expect(await actual.finished).toBe(7)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
