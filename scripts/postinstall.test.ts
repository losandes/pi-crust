import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readSnapshot } from './machine-examples'
import { main } from './postinstall'

for (const mode of [
  'global',
  'local',
  'unset',
  'existing',
  'other-owner',
  'no-uid',
  'blocked',
  'override',
] as const) {
  test(
    [
      `given install mode ${mode}`,
      'when the install hook runs',
      'it should place examples only for an eligible absent global target and always succeed',
    ].join(', '),
    () => {
      // given
      const home = mkdtempSync(join(tmpdir(), 'crust-postinstall-'))
      using _cleanup = {
        [Symbol.dispose]: () => rmSync(home, { recursive: true, force: true }),
      }
      const templates = join(import.meta.dir, '../templates')
      const directory =
        mode === 'override' || mode === 'blocked'
          ? join(home, 'elsewhere/config')
          : join(home, '.pi-crust/config')
      if (mode === 'existing') {
        mkdirSync(directory, { recursive: true })
        writeFileSync(join(directory, 'mine'), 'owned')
      }
      if (mode === 'blocked') writeFileSync(join(home, 'elsewhere'), 'blocked')
      const before = mode === 'existing' ? readSnapshot(directory) : undefined
      const env = {
        HOME: home,
        npm_config_global:
          mode === 'local' ? 'false' : mode === 'unset' ? undefined : 'true',
        CRUST_MACHINE_CONFIG:
          mode === 'override' || mode === 'blocked' ? directory : undefined,
      }
      // when
      const actual = main({
        env,
        templates,
        uid:
          mode === 'no-uid'
            ? undefined
            : statSync(home).uid + (mode === 'other-owner' ? 1 : 0),
      })()
      // then
      expect(actual).toBe(0)
      if (['global', 'no-uid', 'override'].includes(mode))
        expect(readSnapshot(directory)).toEqual(
          readSnapshot(join(templates, 'machine/config')),
        )
      else if (mode === 'existing')
        expect(readSnapshot(directory)).toEqual(before)
      else expect(existsSync(directory)).toBe(false)
      if (mode === 'override')
        expect(existsSync(join(home, '.pi-crust'))).toBe(false)
    },
  )
}
