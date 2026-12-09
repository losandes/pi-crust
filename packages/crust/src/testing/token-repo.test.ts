import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { tokenRepo } from './token-repo'

for (const options of [
  {},
  { relative: true },
  { linked: true },
  { overrideData: true },
  { overrideDb: true },
  { separateData: true },
])
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given token fixture ${JSON.stringify(options)}`,
      'when created',
      'it should place its trace configuration and invocation consistently',
    ].join(', '),
    () => {
      // given — the table or definition supplies the input
      // when
      using f = tokenRepo(options)
      // then
      expect(existsSync(f.dbPath)).toBe(true)
      expect(existsSync(f.configPath)).toBe(true)
      expect(
        JSON.parse(readFileSync(join(f.sessionDir, 'invocation.json'), 'utf8')),
      ).toEqual({ command: 'run', argv: [], cwd: f.root })
    },
  )
test.skipIf(SKIP_INTEGRATION)(
  [
    'given a token fixture',
    'when sessions is invoked',
    'it should print its run id and dispose all owned paths',
  ].join(', '),
  () => {
    // given
    const f = tokenRepo()
    const root = f.root
    try {
      // when
      const result = f.invoke('sessions', [])
      // then
      expect(result.exitCode).toBe(0)
      expect(result.stdout.toString()).toContain(f.runId)
    } finally {
      f[Symbol.dispose]()
    }
    expect(existsSync(root)).toBe(false)
  },
)
