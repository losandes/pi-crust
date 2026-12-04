import { expect, test } from 'bun:test'
import { devNull } from 'node:os'
import { resolveConfigPath } from './resolve-config-path'

for (const [root, env, typed, expected] of [
  [undefined, {}, undefined, devNull],
  ['/repo', {}, undefined, 'pi-crust.toml'],
  ['/repo', { CRUST_CONFIG: 'env.toml' }, undefined, 'env.toml'],
  [undefined, { CRUST_CONFIG: 'env.toml' }, 'typed.toml', 'typed.toml'],
] as const)
  test(
    [
      `given configuration selection ${expected}`,
      'when resolved',
      'it should apply typed repository and environment precedence',
    ].join(', '),
    () => {
      // given — the table or definition supplies the input
      // when
      const actual = resolveConfigPath({ env, repositoryRoot: root })(typed)
      // then
      expect(actual).toBe(expected)
    },
  )
