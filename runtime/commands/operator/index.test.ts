import { expect, test } from 'bun:test'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { operatorCommand } from './index'

test(
  [
    'given a configured operator request',
    'when executed',
    'it should run only its planner stage and carry the status',
  ].join(', '),
  async () => {
    // given
    using f = configurationFixture()
    let seen: unknown[] = []
    const command = operatorCommand({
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
for (const activities of ['', 'work'])
  test(
    [
      `given operator activities ${activities}`,
      'when validated',
      'it should accept the empty value and reject competing instructions',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      const command = operatorCommand({ runWorkflow: () => Promise.resolve(0) })
      // when
      const result = await runDefinition(
        command,
        f.ports,
      )(['request', '--activities', activities])
      // then
      expect(result.code).toBe(activities === '' ? 0 : 2)
      if (activities !== '')
        expect(result.warned[0]).toContain('competing instructions')
    },
  )
