import { expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { tokenRepo } from '../../testing/token-repo'
import { consultCommand } from './consult-command'

for (const mode of ['ask', 'amend'] as const)
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given a finished activity',
      `when ${mode} accepts file text`,
      'it should record an amend exactly once before invoking and leave asks out of steering',
    ].join(', '),
    async () => {
      // given
      using f = tokenRepo({ separateData: true })
      const file = join(f.root, 'text.md')
      writeFileSync(file, ' shorten section 3 ')
      let invoked = 0
      const command = consultCommand(mode)({
        invoke: () => {
          invoked += 1
          const tracer = createTracer(f.dbPath, join(f.root, 'events.jsonl'))
          const notes = tracer.eventsNamed(f.runId, 'developer_note')
          tracer.close()
          expect(notes).toHaveLength(mode === 'amend' ? 1 : 0)
          if (mode === 'amend') {
            expect(notes[0]).toMatchObject({
              label: 'amend',
              note: 'shorten section 3',
            })
            expect(
              readFileSync(
                join(f.sessionDir, 'context_handoff', 'steering.md'),
                'utf8',
              ),
            ).toContain('shorten section 3')
          }
          return Promise.resolve({ ok: true, output: 'answer' })
        },
      })
      const ports = {
        env: {
          CRUST_CONFIG: f.configPath,
          CRUST_DB: f.dbPath,
          CRUST_DATA_DIR: f.dataDir,
          CRUST_MACHINE_CONFIG: join(f.root, 'missing-machine'),
        },
        cwd: f.root,
        repositoryRoot: f.root,
      }
      // when
      const actual = await runDefinition(
        command,
        ports,
      )([f.runId, 'build', '--file', file])
      const refused = await runDefinition(
        command,
        ports,
      )([f.runId, 'build', '--file', './missing.md'])
      // then
      expect(actual.code).toBe(0)
      expect(refused.code).toBe(2)
      expect(refused.warned.join('\n')).toContain('./missing.md')
      expect(invoked).toBe(1)
    },
  )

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
