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

for (const scenario of [
  { argv: ['--import', '#212', '--import', 'review.md'], valid: true },
  { argv: [], valid: false },
  { argv: ['words', '--file', 'request.md'], valid: false },
  { argv: ['--file', '/no-such-request-file'], valid: false },
  { argv: ['--import', 'conversation.jsonl'], valid: false },
]) {
  test(
    [
      'given a run command',
      `when starting with ${scenario.argv.join(' ')}`,
      'it should accept explicit imports or reject before the workflow',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      let seen: readonly unknown[] = []
      const command = triageCommand({
        runWorkflow: (args) => {
          seen = [...seen, args]
          return Promise.resolve(7)
        },
      })
      // when
      const result = await runDefinition(
        command,
        f.ports,
      )([...scenario.argv, '--config', f.config, '--lifecycle', 'ship'])
      // then
      expect(result.code).toBe(scenario.valid ? 7 : 2)
      expect(seen).toHaveLength(scenario.valid ? 1 : 0)
      if (scenario.valid)
        expect(seen[0]).toMatchObject({
          prompt: '',
          imports: [
            { kind: 'github-issue', number: 212 },
            { kind: 'document', path: 'review.md' },
          ],
        })
    },
  )
}
