import { expect, test } from 'bun:test'
import { invokeDefinition } from '../../testing/definition-fixture.test'
import { COMMANDS } from '..'
import command from './index'

const main = (argv: readonly string[]) =>
  invokeDefinition(command, {
    env: process.env,
    cwd: process.cwd(),
    repositoryRoot: process.cwd(),
    commands: COMMANDS,
  })(argv)

test(
  [
    'given approve without a run id',
    'when executing its entry function',
    'it should return the usage exit code',
  ].join(', '),
  async () => {
    // given
    const argv: readonly string[] = []
    // when
    const actual = await main(argv)
    // then
    expect(actual).toBe(2)
  },
)
