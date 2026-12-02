import { expect, test } from 'bun:test'
import {
  configPathFromEnv,
  dataDirFromEnv,
  dbPathFromEnv,
  machineConfigDirFromEnv,
  packageConfigDirFromEnv,
  skipMachineConfigFromEnv,
} from './env-overrides'

for (const [value, expected] of [
  [undefined, false],
  ['', false],
  [' \t ', false],
  ...['true', 'TRUE', 'TrUe', '1', 'false', 'FALSE', 'FaLsE', '0'].flatMap(
    (word) =>
      [word, `'${word}'`, `"${word}"`, `  ${word}  `].map(
        (value) => [value, ['true', '1'].includes(word.toLowerCase())] as const,
      ),
  ),
] as const) {
  test(
    [
      `given skip value ${JSON.stringify(value)}`,
      `when parsed`,
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      // when
      const actual = skipMachineConfigFromEnv({
        CRUST_SKIP_MACHINE_CONFIG: value,
      })
      // then
      expect(actual).toEqual({ status: 'ok', data: expected })
    },
  )
}
for (const value of [
  'yes',
  'on',
  'no',
  '2',
  '""',
  "''",
  '"true\'',
  "' true'",
  '"false "',
  '"\'true\'"',
]) {
  test(
    [
      `given invalid skip value ${JSON.stringify(value)}`,
      `when parsed`,
      `it should explain accepted values`,
    ].join(', '),
    () => {
      // given
      // when
      const actual = skipMachineConfigFromEnv({
        CRUST_SKIP_MACHINE_CONFIG: value,
      })
      // then
      expect(actual.status).toBe('error')
      if (actual.status === 'error')
        expect(actual.error.message).toBe(
          `CRUST_SKIP_MACHINE_CONFIG is ${JSON.stringify(value.trim())}, which is not accepted. Use true or 1 to skip machine-level setup, false or 0 to allow it, in any letter case and optionally quoted, or leave it unset.`,
        )
    },
  )
}

test(
  [
    'given data/env-overrides::configPathFromEnv',
    'when CRUST_CONFIG names a path',
    'it should return that path',
  ].join(', '),
  () => {
    // given
    const env = { CRUST_CONFIG: 'other/roster.toml' }

    // when
    const actual = configPathFromEnv(env)

    // then
    expect(actual).toBe('other/roster.toml')
  },
)

test(
  [
    'given data/env-overrides::configPathFromEnv',
    'when CRUST_CONFIG is absent',
    'it should return undefined so the caller falls through to its default',
  ].join(', '),
  () => {
    // given
    const env = { PATH: '/usr/bin' }

    // when
    const actual = configPathFromEnv(env)

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given data/env-overrides::dbPathFromEnv',
    'when CRUST_DB holds only whitespace',
    'it should read as unset rather than as a path of spaces',
  ].join(', '),
  () => {
    // given
    const env = { CRUST_DB: '   ' }

    // when
    const actual = dbPathFromEnv(env)

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given data/env-overrides::dbPathFromEnv',
    'when CRUST_DB names a path with surrounding whitespace',
    'it should return the trimmed path',
  ].join(', '),
  () => {
    // given
    const env = { CRUST_DB: '  adws/adw_data/sssf.db \n' }

    // when
    const actual = dbPathFromEnv(env)

    // then
    expect(actual).toBe('adws/adw_data/sssf.db')
  },
)

for (const [variable, resolve] of [
  ['CRUST_DATA_DIR', dataDirFromEnv],
  ['CRUST_MACHINE_CONFIG', machineConfigDirFromEnv],
  ['CRUST_PACKAGE_CONFIG', packageConfigDirFromEnv],
] as const) {
  for (const value of [undefined, '', '   ', ' /config/directory ']) {
    test(
      [
        `given ${variable} as ${String(value)}`,
        'when resolving its directory',
        'it should trim a value and treat blank as absent',
      ].join(', '),
      () => {
        // given
        // when
        const actual = resolve({ [variable]: value })
        // then
        expect(actual).toBe(value?.trim() || undefined)
      },
    )
  }
}
