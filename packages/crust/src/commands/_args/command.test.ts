import { expect, test } from 'bun:test'
import { runDefinition } from '../../testing/run-command'
import { defineArgs } from './arg-specs'
import { defineCommand, reportUsage } from './command'
import { renderUsage } from './render-usage'
import { configArg, runIdArg } from './shared-args'

const meta = {
  name: 'sample',
  group: 'running work',
  summary: 'sample command',
  examples: [],
  env: [],
  repository: true,
} as const
for (const messages of [
  ['config not found'],
  ['first failure', 'second failure'],
])
  test(
    [
      `given usage errors ${messages.join(', ')}`,
      'when reported',
      'it should return usage status and print each message before usage and hint',
    ].join(', '),
    () => {
      // given
      const command = { ...meta, args: defineArgs({ config: configArg }) }
      let warned: readonly string[] = []
      // when
      const actual = reportUsage(
        {
          warn: (line) => {
            warned = [...warned, line]
          },
        },
        command,
      )(messages)
      // then
      expect(actual).toBe(2)
      expect(warned).toEqual([
        ...messages.map((message) => `crust sample: ${message}`),
        renderUsage(command),
        'Run `crust help sample` for every argument.',
      ])
    },
  )
test(
  [
    'given an invalid command line',
    'when a definition runs',
    'it should report usage without reaching the handler',
  ].join(', '),
  async () => {
    // given
    const command = defineCommand({
      ...meta,
      args: defineArgs({ runId: runIdArg }),
      handler: () => () => {
        throw new Error('must not call')
      },
    })
    // when
    const actual = await runDefinition(command)(['--unknown'])
    // then
    expect(actual).toEqual({
      code: 2,
      said: [],
      warned: [
        'crust sample: unknown flag: --unknown',
        renderUsage(command),
        'Run `crust help sample` for every argument.',
      ],
    })
  },
)
test(
  [
    'given a valid command line',
    'when a definition runs',
    'it should pass typed arguments and return the handler status',
  ].join(', '),
  async () => {
    // given
    const command = defineCommand({
      ...meta,
      args: defineArgs({ runId: runIdArg }),
      handler: (ports) => (args) => {
        ports.say(args.runId)
        return Promise.resolve(7)
      },
    })
    // when
    const actual = await runDefinition(command)(['abc'])
    // then
    expect(actual).toEqual({ code: 7, said: ['abc'], warned: [] })
  },
)
