import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configText } from '../../testing/config-document'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { runCommand } from './index'

for (const boundary of ['workflow request', 'parsed command request'])
  test(
    [
      `given ${boundary}`,
      'when the named lifecycle is not offered',
      'it should report the planning error and return usage without starting a run',
    ].join(', '),
    async () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-compose-'))
      const config = join(root, 'pi-crust.toml')
      writeFileSync(
        config,
        configText({
          activities: [
            {
              name: 'identify',
              purpose: 'Do the identify work and report it',
              prompts: '.',
            },
          ],
        }),
      )
      const command = runCommand({
        runWorkflow: () => {
          throw new Error('must not run')
        },
      })
      try {
        // when
        const result = await runDefinition(command)([
          'x',
          '--config',
          config,
          '--lifecycle',
          'does-not-exist',
        ])
        // then
        expect(result.code).toBe(2)
        expect(result.warned).toHaveLength(1)
        expect(result.warned[0]).toContain('unknown lifecycle')
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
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
      const command = runCommand({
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
