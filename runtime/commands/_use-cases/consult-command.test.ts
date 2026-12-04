import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { consultCommand } from './consult-command'

for (const mode of ['ask', 'amend'] as const)
  for (const argv of [
    [],
    ['run'],
    ['run', 'build'],
    ['run', 'build', ''],
    ['run', 'build', 'unquoted', 'words'],
  ])
    test(
      [
        `given ${mode} ${JSON.stringify(argv)}`,
        'when consulted',
        'it should validate words before attempting a lookup',
      ].join(', '),
      async () => {
        // given
        using f = configurationFixture()
        const tracer = createTracer(
          join(f.root, 'crust.db'),
          join(f.root, 'events.jsonl'),
        )
        tracer.close()
        const command = consultCommand(mode)({
          invoke: () => {
            throw new Error('must not run')
          },
        })
        // when
        const result = await runDefinition(command, f.ports)(argv)
        // then
        expect(result.code).toBe(argv.length >= 4 ? 1 : 2)
      },
    )
