import { expect, test } from 'bun:test'
import activate, { activateWith, type TPi } from './index.ts'

for (const outcome of ['ok', 'not-found', 'failed', 'timed-out'] as const) {
  test(
    [
      `given an activated extension and catalogue ${outcome}`,
      'when completing',
      'it should discover lazily and offer the full line',
    ].join(', '),
    async () => {
      // given
      let registrations: Parameters<TPi['registerCommand']>[] = []
      let sends: string[] = []
      let runs: unknown[] = []
      const pi: TPi = {
        registerCommand: (...args) => {
          registrations = [...registrations, args]
        },
        getCommands: () => [
          {
            name: 'skill:pi-crust',
            source: 'skill',
            sourceInfo: { path: '/skill' },
          },
        ],
        sendUserMessage: (text) => {
          sends = [...sends, text]
        },
      }
      activateWith({
        runCrustList: (options) => {
          runs = [...runs, options]
          return Promise.resolve(
            outcome === 'ok'
              ? {
                  outcome,
                  stdout: JSON.stringify({
                    schema_version: 1,
                    lifecycles: [
                      { name: 'nightly-audit', description: 'Audit.' },
                    ],
                    activities: [],
                  }),
                }
              : { outcome },
          )
        },
        cwd: () => '/repo',
        now: () => 0,
        sleep: async () => {},
        warn: () => {},
        readSkillFile: () => ({ status: 'ok', data: 'body' }),
      })(pi)
      expect(runs).toEqual([])
      expect(registrations).toHaveLength(1)
      const [name, command] = registrations[0] as Parameters<
        TPi['registerCommand']
      >
      // when
      const commands = await command.getArgumentCompletions('re')
      const lifecycles = await command.getArgumentCompletions('ni')
      await command.handler('hello', {
        hasUI: true,
        mode: 'rpc',
        isIdle: () => true,
        waitForIdle: async () => {},
        ui: { notify: () => {} },
      })
      // then
      expect(name).toBe('crust')
      expect(command.description).toBe(
        'Drive pi-crust by crust command name or plain intent, through the pi-crust skill',
      )
      expect(commands.map(({ label }) => label)).toEqual(
        outcome === 'not-found' ? [] : ['resume', 'report', 'report-json'],
      )
      expect(lifecycles).toEqual(
        outcome === 'ok'
          ? [
              {
                label: 'nightly-audit',
                value: 'run --lifecycle nightly-audit ',
                description: 'Lifecycle: Audit.',
              },
            ]
          : [],
      )
      expect(runs).toEqual([{ cwd: '/repo', timeoutMs: 2000 }])
      expect(sends).toHaveLength(1)
    },
  )
}
test(
  [
    'given the default activation',
    'when registering with Pi',
    'it should register just one command without performing IO',
  ].join(', '),
  () => {
    // given
    let registrations: unknown[] = []
    const pi = {
      registerCommand: (...args: unknown[]) => {
        registrations = [...registrations, args]
      },
    } as TPi
    // when
    activate(pi)
    // then
    expect(registrations).toHaveLength(1)
  },
)
