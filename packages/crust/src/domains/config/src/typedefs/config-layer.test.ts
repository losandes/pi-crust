import { expect, test } from 'bun:test'
import {
  configFaultSchema,
  LAYER_FILE_KEYS,
  REPOSITORY_FILE_KEYS,
} from './config-layer'

for (const cause of [
  { kind: 'malformed', path: '/x', line: 1, column: 2 },
  { kind: 'unreadable', path: '/x', code: 'EACCES' },
  { kind: 'missing', path: '/x' },
  { kind: 'invalid-settings', keys: ['defaults.protected.read'] },
  { kind: 'unknown' },
]) {
  test(
    [
      'given @SC6 a fault cause',
      `when parsing ${cause.kind}`,
      'it should recognize only supported kinds',
    ].join(', '),
    () => {
      // given
      // when
      const actual = configFaultSchema.safeParse(cause)
      // then
      expect(actual.success).toBe(cause.kind !== 'unknown')
    },
  )
}

for (const [file, accepted] of [
  ['crust.activities.toml', true],
  ['crust.config.toml', false],
  ['crust.lifecycles.toml', false],
] as const) {
  test(
    [
      `given #277 SC2 the accepted keys of ${file}`,
      'when checking lane placement',
      'it should accept lanes only in Activity and repository settings',
    ].join(', '),
    () => {
      // given
      const keys = LAYER_FILE_KEYS[file]
      // when
      const actual = keys?.includes('lanes')
      // then
      expect(actual).toBe(accepted)
      expect(REPOSITORY_FILE_KEYS).toContain('lanes')
    },
  )
}
