import { expect, test } from 'bun:test'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import command from './index'

test(
  [
    'given the init definition',
    'when an undeclared flag is supplied',
    'it should refuse before running the handler',
  ].join(', '),
  async () => {
    // given — the table or definition supplies the input
    // when
    const actual = await runDefinition(command)(['--zz-not-a-flag'])
    // then
    expect(actual.code).toBe(2)
    expect(actual.warned[0]).toContain('--zz-not-a-flag')
  },
)

test(
  [
    'given the live init definition in a disposable directory',
    'when setup is explicitly noninteractive',
    'it should use the supplied home and repository without touching machine state',
  ].join(', '),
  async () => {
    // given
    using f = configurationFixture()
    // when
    const result = await runDefinition(command, {
      ...f.ports,
      env: { ...f.ports.env, HOME: f.root, CRUST_SKIP_MACHINE_CONFIG: 'true' },
    })(['--yes'])
    // then
    expect(result.code).toBe(0)
    expect(result.said[0]).toContain(f.root)
  },
)
