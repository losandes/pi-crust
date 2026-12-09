import { expect, test } from 'bun:test'
import { observeEnv } from '../../domains/trace'
import { runDefinition } from '../../testing/run-command'
import { observeCommand } from './index'

for (const argv of [
  [],
  ['--host'],
  ['--host', '127.0.0.1', '--open', '--strictPort'],
  ['--host=localhost'],
  ['--zz-not-a-flag'],
])
  test(
    [
      `given observe ${JSON.stringify(argv)}`,
      'when launched through injected process ports',
      'it should forward accepted launch options and carry the child status',
    ].join(', '),
    async () => {
      // given
      const child = {
        exitCode: undefined,
        signalCode: undefined,
        kill: () => {},
        on: (_event: string, listener: (code: number) => void) => {
          queueMicrotask(() => listener(7))
        },
      }
      const command = observeCommand({
        app: '/fixture',
        execPath: 'node',
        exists: () => true,
        settings: () => ({
          db: '/fixture/db',
          launch: observeEnv(undefined, {}),
        }),
        spawn: () => child as never,
        spawnSync: () => ({ status: 0, stderr: '' }),
        say: () => {},
        onStop: () => {},
      })
      // when
      const result = await runDefinition(command)(argv)
      // then
      expect(result.code).toBe(argv.includes('--zz-not-a-flag') ? 2 : 7)
    },
  )
test(
  [
    'given unavailable observe assets',
    'when launched',
    'it should return the launcher refusal instead of waiting for a child',
  ].join(', '),
  async () => {
    // given
    const command = observeCommand({
      app: '/fixture',
      execPath: 'node',
      exists: () => false,
      settings: () => ({ db: '', launch: observeEnv(undefined, {}) }),
      spawn: () => {
        throw new Error('must not spawn')
      },
      spawnSync: () => ({ status: 0, stderr: '' }),
      say: () => {},
      onStop: () => {},
    })
    // when
    const result = await runDefinition(command)([])
    // then
    expect(result.code).toBe(2)
  },
)
