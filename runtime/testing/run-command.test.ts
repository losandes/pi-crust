import { expect, test } from 'bun:test'
import { defineArgs } from '../commands/_args/arg-specs'
import { defineCommand } from '../commands/_args/command'
import { runDefinition } from './run-command'

const meta = {
  name: 'sample',
  group: 'running work',
  summary: 'sample command',
  examples: [],
  env: [],
  repository: true,
} as const
test(
  [
    'given default command ports',
    'when run through the helper',
    'it should capture both streams and return the handler status',
  ].join(', '),
  async () => {
    // given
    const command = defineCommand({
      ...meta,
      args: defineArgs({}),
      handler: (ports) => () => {
        ports.say(ports.cwd)
        ports.say(String(ports.env === process.env))
        ports.warn(ports.repositoryRoot ?? 'outside')
        ports.warn(String(ports.commands.length))
        return Promise.resolve(8)
      },
    })
    // when
    const actual = await runDefinition(command)([])
    // then
    expect(actual).toEqual({
      code: 8,
      said: [process.cwd(), 'true'],
      warned: [process.cwd(), '0'],
    })
  },
)
test(
  [
    'given overridden command ports',
    'when run through the helper',
    'it should use the supplied environment root and registry while capturing output',
  ].join(', '),
  async () => {
    // given
    const command = defineCommand({
      ...meta,
      args: defineArgs({}),
      handler: (ports) => () => {
        ports.say(ports.env.VALUE ?? '')
        ports.say(ports.cwd)
        ports.warn(ports.repositoryRoot ?? 'outside')
        ports.warn(String(ports.commands.length))
        return Promise.resolve(0)
      },
    })
    // when
    const actual = await runDefinition(command, {
      env: { VALUE: 'custom' },
      cwd: '/custom',
      repositoryRoot: undefined,
      commands: [command],
    })([])
    // then
    expect(actual).toEqual({
      code: 0,
      said: ['custom', '/custom'],
      warned: ['outside', '1'],
    })
  },
)
