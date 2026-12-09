import { expect, test } from 'bun:test'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { lifecycleCommand } from './lifecycle-command'

for (const name of ['ship', 'ship-plan', 'ship-outcome', 'gh-issue'])
  for (const argv of [
    [],
    ['x', '--frob'],
    ['x', '--name'],
    ['x', '--lifecycle', 'bugfix'],
    ['x', '--lifecycle=bugfix'],
    ['x', '-l', 'bugfix'],
    ['x', '-l=bugfix'],
    ['x', '--lifecycle', 'bugfix', '--activities', 'plan,build'],
    ['x', '--activities', 'plan,build'],
    ['x', '--activities=plan,build'],
    ['x', '-a', 'plan,build'],
    ['x', '-a=plan,build'],
    ['x', '--lifecycle', name, '-a', 'plan,build'],
  ])
    test(
      [
        `given ${name} ${JSON.stringify(argv)}`,
        'when validated',
        'it should reject before starting a workflow',
      ].join(', '),
      async () => {
        // given
        const command = lifecycleCommand(name)({
          runWorkflow: () => {
            throw new Error('must not run')
          },
        })
        // when
        const result = await runDefinition(command)(argv)
        // then
        expect(result.code).toBe(2)
        expect(result.said).toEqual([])
        expect(result.warned.at(-1)).toBe(
          `Run \`crust help ${name}\` for every argument.`,
        )
        if (argv.includes('bugfix') || argv.some((a) => a.endsWith('=bugfix')))
          expect(result.warned[0]).toContain('conflicts with this command')
        else if (
          argv.some(
            (a) =>
              a === '--activities' ||
              a === '-a' ||
              a.startsWith('--activities=') ||
              a.startsWith('-a='),
          )
        )
          expect(result.warned[0]).toContain('cannot both be given')
      },
    )
for (const argv of [
  ['x'],
  ['x', '--lifecycle', 'ship'],
  ['x', '--name', '--lifecycle'],
  ['x', '--lifecycle', 'bugfix', '-l=ship'],
])
  test(
    [
      `given compatible ship ${JSON.stringify(argv)}`,
      'when run',
      'it should pin the configured lifecycle and preserve parsed values',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      let request: unknown
      const command = lifecycleCommand('ship')({
        runWorkflow: (args) => {
          request = args
          return Promise.resolve(7)
        },
      })
      // when
      const result = await runDefinition(
        command,
        f.ports,
      )([...argv, '--config', f.config])
      // then
      expect(result.code).toBe(7)
      expect(request).toMatchObject({ lifecycle: 'ship' })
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
      const command = lifecycleCommand('ship')({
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
