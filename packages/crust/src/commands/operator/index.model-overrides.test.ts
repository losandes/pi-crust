import { expect, test } from 'bun:test'
import { runDefinition } from '../../testing/run-command'
import { renderUsage } from '../_args/render-usage'
import { operatorCommand } from './index'

for (const argv of [
  ['--model', 'build=openai/gpt-5@high'],
  ['--model=build=openai/gpt-5@high'],
  ['-m', 'build=@high'],
  ['-m=build=@high'],
  ['--model='],
])
  test(
    [
      `given operator model override ${JSON.stringify(argv)}`,
      'when refused',
      'it should print exactly the message usage and hint without reading config',
    ].join(', '),
    async () => {
      // given
      const command = operatorCommand({
        runWorkflow: () => {
          throw new Error('must not run')
        },
      })
      // when
      const result = await runDefinition(command)([
        'do the work',
        '--config',
        '/nonexistent/crust-model-overrides.toml',
        ...argv,
      ])
      // then
      expect(result).toEqual({
        code: 2,
        said: [],
        warned: [
          'crust operator: --model applies to `crust run` only — the operator chooses its activities as it goes, so which ones an override reaches cannot be known when the run starts',
          renderUsage(command),
          'Run `crust help operator` for every argument.',
        ],
      })
    },
  )
