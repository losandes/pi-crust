import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { recordedRunDirectories, sessionsDirIn } from './index'

test(
  [
    'given SC3 the public run directory API and no database',
    'when listing recorded run directories',
    'it should return an empty listing',
  ].join(', '),
  () => {
    // given
    const root = mkdtempSync(join(tmpdir(), 'run-directories-api-'))
    try {
      // when
      const actual = recordedRunDirectories({
        dbPath: join(root, 'crust.db'),
        sessionsDir: sessionsDirIn(root),
      })()
      // then
      expect(actual).toEqual([])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
