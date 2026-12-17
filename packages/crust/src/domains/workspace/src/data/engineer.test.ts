import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { engineerName } from './engineer'

const withEnv = <TResult>(
  variables: Readonly<Record<string, string | undefined>>,
  body: () => TResult,
): TResult => {
  const previous = Object.fromEntries(
    Object.keys(variables).map((key): readonly [string, string | undefined] => [
      key,
      process.env[key],
    ]),
  )
  const apply = (
    values: Readonly<Record<string, string | undefined>>,
  ): void => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key]
      // biome-ignore lint/plugin: process.env is the external API this adapter controls and restores
      else process.env[key] = value
    }
  }
  try {
    apply(variables)
    return body()
  } finally {
    apply(previous)
  }
}

const inDir = <TResult>(dir: string, body: () => TResult): TResult => {
  const previous = process.cwd()
  try {
    process.chdir(dir)
    return body()
  } finally {
    process.chdir(previous)
  }
}

test(
  [
    'given data/engineer::engineerName',
    'when ENGINEER_NAME is set in the environment',
    'it should use it rather than asking git',
  ].join(', '),
  () => {
    // given
    const variables = { ENGINEER_NAME: 'quality lane' }

    // when
    const actual = withEnv(variables, engineerName)

    // then
    expect(actual).toEqual('quality lane')
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given data/engineer::engineerName',
    'when ENGINEER_NAME is unset and git has a configured user.name',
    'it should use what git reports',
  ].join(', '),
  () => {
    // given
    const variables = {
      ENGINEER_NAME: undefined,
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'user.name',
      GIT_CONFIG_VALUE_0: 'git user',
    }

    // when
    const actual = withEnv(variables, engineerName)

    // then
    expect(actual).toEqual('git user')
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given data/engineer::engineerName',
    'when ENGINEER_NAME is unset and git has no configured user.name',
    'it should fall back to $USER, or the literal "engineer"',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-engineer-'))
    const variables = {
      ENGINEER_NAME: undefined,
      GIT_CONFIG_COUNT: undefined,
      GIT_CONFIG_GLOBAL: devNull,
      GIT_CONFIG_SYSTEM: devNull,
      USER: undefined,
    }
    try {
      // when
      const withoutUser = inDir(dir, () => withEnv(variables, engineerName))
      const withUser = inDir(dir, () =>
        withEnv({ ...variables, USER: 'someone' }, engineerName),
      )

      // then
      expect(withoutUser).toEqual('engineer')
      expect(withUser).toEqual('someone')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
