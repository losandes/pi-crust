import { expect, test } from 'bun:test'
import { LAYER_FILE_KEYS, REPOSITORY_FILE_KEYS } from './config-layer'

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
