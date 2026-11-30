import { expect, test } from 'bun:test'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { machineConfigDir } from './machine-config-dir'

for (const [env, expected] of [
  [{ CRUST_MACHINE_CONFIG: '/custom/config' }, '/custom/config'],
  [
    { CRUST_MACHINE_CONFIG: '   ', HOME: '/scratch' },
    '/scratch/.pi-crust/config',
  ],
  [{ HOME: '/scratch' }, '/scratch/.pi-crust/config'],
  [{ CRUST_MACHINE_CONFIG: 'relative/config' }, resolve('relative/config')],
  [{}, join(homedir(), '.pi-crust/config')],
] as const) {
  test(
    [
      'given a machine environment',
      `when resolving ${JSON.stringify(env)}`,
      'it should select an absolute configuration directory',
    ].join(', '),
    () => {
      // given
      // when
      const actual = machineConfigDir(env)
      // then
      expect(actual).toBe(expected)
    },
  )
}
