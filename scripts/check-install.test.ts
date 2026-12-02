import { expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '../runtime/testing/integration'
import { main } from './check-install'

for (const mode of ['real', 'failed', 'empty'] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given a ${mode} installer`,
      'when checking a fresh install',
      'it should return the corresponding verification status',
    ].join(', '),
    () => {
      // given
      const scratch = mkdtempSync(join(tmpdir(), 'crust-check-fixture-'))
      using _cleanup = {
        [Symbol.dispose]: () =>
          rmSync(scratch, { recursive: true, force: true }),
      }
      const real = join(import.meta.dir, '..')
      if (mode !== 'real') {
        mkdirSync(join(scratch, 'scripts'))
        writeFileSync(
          join(scratch, 'scripts/install.ts'),
          `process.exit(${mode === 'failed' ? 3 : 0})`,
        )
        mkdirSync(join(scratch, 'references'))
        cpSync(
          join(real, 'references/config.md'),
          join(scratch, 'references/config.md'),
        )
        cpSync(join(real, 'templates'), join(scratch, 'templates'), {
          recursive: true,
        })
      }
      // when
      const actual = main({
        packageRoot: mode === 'real' ? real : scratch,
        stdio: 'ignore',
        warn: () => undefined,
      })()
      // then
      expect(actual).toBe(mode === 'real' ? 0 : mode === 'failed' ? 2 : 1)
    },
  )
}
