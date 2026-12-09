import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from './make-config'

for (const mode of ['fresh', 'existing', 'force'] as const) {
  test(
    [
      `given a ${mode} repository file`,
      'when generating configuration',
      'it should write only when permitted',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-make-'))
      using _cleanup = {
        [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
      }
      const template = join(
        import.meta.dir,
        '../../../../../templates/project/pi-crust.toml',
      )
      const destination = join(root, 'pi-crust.toml')
      if (mode !== 'fresh') writeFileSync(destination, '# mine\n')
      // when
      const status = main({ root, template, write: () => undefined })(
        mode === 'force' ? ['--force'] : [],
      )
      // then
      expect(status).toBe(mode === 'existing' ? 1 : 0)
      expect(readFileSync(destination, 'utf8')).toBe(
        mode === 'existing' ? '# mine\n' : readFileSync(template, 'utf8'),
      )
    },
  )
}
