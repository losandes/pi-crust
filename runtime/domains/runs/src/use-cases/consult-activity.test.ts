import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENGINEER_ACTION_EVENT } from '../../../../../lib/engineer-actions'
import { tokenRepo } from '../../../../testing/token-repo'
import { createTracer } from '../../../trace'
import { consultActivity, type TConsultPorts } from './consult-activity'

for (const situation of [
  'usage',
  'missing',
  'session',
  'failed',
  'ask',
  'amend',
  'grouped',
  'live',
] as const) {
  test(
    [
      `given an activity consultation with ${situation}`,
      'when consulting through injected process ports',
      'it should retain validation, ownership and exit behavior',
    ].join(', '),
    async () => {
      // given
      using fixture = tokenRepo({ separateData: true })
      const runDir =
        situation === 'grouped'
          ? join(fixture.dataDir, 'sessions', 'owner', 'repo', fixture.runId)
          : fixture.sessionDir
      if (situation === 'grouped') {
        const { cpSync } = await import('node:fs')
        cpSync(fixture.sessionDir, runDir, { recursive: true })
        const registry = new Database(fixture.dbPath)
        registry.run('INSERT INTO run_directories VALUES (?, ?)', [
          fixture.runId,
          'owner/repo',
        ])
        registry.close()
      }
      const handoff = join(runDir, 'context_handoff')
      const own = join(handoff, 'build.md')
      const other = join(handoff, 'plan.md')
      writeFileSync(own, 'original build')
      writeFileSync(other, 'original plan')
      const db = new Database(fixture.dbPath)
      db.run(
        'INSERT INTO events (run_id, activity_run_id, type, payload_json) VALUES (?,?,?,?)',
        [
          fixture.runId,
          `${fixture.runId}_01_build`,
          'artifacts',
          JSON.stringify({ created: ['build.md'] }),
        ],
      )
      if (situation === 'session') db.run('DELETE FROM agent_sessions')
      if (situation === 'live') {
        db.run("UPDATE sessions SET status='running'")
        db.run('INSERT INTO processes (run_id, kind, pid) VALUES (?,?,?)', [
          fixture.runId,
          'run',
          process.pid,
        ])
      }
      db.close()
      const ports: TConsultPorts = {
        env: {
          ...process.env,
          CRUST_CONFIG: fixture.configPath,
          CRUST_MACHINE_CONFIG: '/nonexistent/crust-machine-config',
          CRUST_DB: fixture.dbPath,
          CRUST_DATA_DIR: fixture.dataDir,
        },
        cwd: fixture.root,
        say: () => undefined,
        invoke: (argv) => {
          const tracer = createTracer(
            fixture.dbPath,
            join(runDir, 'events.jsonl'),
          )
          const actions = tracer.eventsNamed(
            fixture.runId,
            ENGINEER_ACTION_EVENT,
          )
          expect(actions).toHaveLength(situation === 'amend' ? 1 : 0)
          if (situation === 'amend')
            expect(actions[0]).toMatchObject({
              action: 'amend',
              text: 'explain this',
              activity: 'build',
            })
          tracer.close()
          if (situation === 'grouped') expect(argv.join(' ')).toContain(runDir)
          if (situation === 'amend') {
            chmodSync(own, 0o644)
            chmodSync(other, 0o644)
            writeFileSync(own, 'amended build')
            writeFileSync(other, 'unauthorized plan change')
          }
          return Promise.resolve({
            ok: situation !== 'failed',
            output: 'fixture answer',
          })
        },
      }

      // when
      const actual = await consultActivity(ports)(
        situation === 'amend' || situation === 'live' || situation === 'missing'
          ? 'amend'
          : 'ask',
        situation === 'usage'
          ? []
          : [
              fixture.runId,
              situation === 'missing' ? 'missing' : 'build',
              'explain this',
            ],
      )

      // then
      const recorded = createTracer(
        fixture.dbPath,
        join(runDir, 'events.jsonl'),
      )
      expect(
        recorded.eventsNamed(fixture.runId, ENGINEER_ACTION_EVENT),
      ).toHaveLength(situation === 'amend' ? 1 : 0)
      recorded.close()
      expect(actual).toBe(
        situation === 'usage'
          ? 2
          : ['missing', 'session', 'failed'].includes(situation)
            ? 1
            : 0,
      )
    },
  )
}
