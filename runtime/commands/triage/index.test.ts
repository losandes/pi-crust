import { expect, test } from 'bun:test'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { triageCommand } from './index'

test(
  [
    'given a configured triage request',
    'when executed',
    'it should run only its planner stage and carry the status',
  ].join(', '),
  async () => {
    // given
    using f = configurationFixture()
    let seen: unknown[] = []
    const command = triageCommand({
      runWorkflow: (...args) => {
        seen = [...seen, args]
        return Promise.resolve(7)
      },
    })
    // when
    const result = await runDefinition(
      command,
      f.ports,
    )(['request', '--run-id', 'fixture'])
    // then
    expect(result.code).toBe(7)
    expect(seen).toHaveLength(1)
  },
)
