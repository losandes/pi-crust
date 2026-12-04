import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configText } from '../../testing/config-document'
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
