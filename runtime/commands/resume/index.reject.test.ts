import { expect, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ENGINEER_ACTION_FILENAME } from '../../../lib/engineer-actions'
import {
  gateFixture,
  portsFor,
  QUESTION,
  work,
} from '../../domains/runs/src/use-cases/human-gate-fixture.test'
import { runWorkflow } from '../../domains/runs/src/use-cases/run-workflow'
import { acceptanceFixture } from '../../domains/runs/src/use-cases/run-workflow.acceptance.test'
import { resolveWaits } from '../../domains/trace'
import { engineerName } from '../../domains/workspace'
import { EXIT, operatorPlanOutput } from '../../lib/contracts'
import { configText } from '../../testing/config-document'
import { SKIP_INTEGRATION } from '../../testing/integration'
import { runDefinition } from '../../testing/run-command'
import { resumeCommand } from './index'

// The planner adapter drops the agent port; do not launch a live agent in this test.
for (const kind of ['escalated', 'plan'] as const)
  test.skipIf(kind === 'plan')(
    [
      'given a real workflow stopped for a person',
      `when the command rejects ${kind} with text`,
      'it should rerun the named activity with its correction before any successor',
    ].join(', '),
    async () => {
      // given
      using f = gateFixture()
      const config = f.configPath()
      if (kind === 'plan')
        writeFileSync(
          config,
          configText({
            ...f.run.cfg,
            planners: [
              {
                name: 'operator',
                model: 'fixture/operator',
                purpose: 'Choose a chain',
                output: 'operatorPlanOutput',
                prompts: f.dir,
                writes: [],
                attempts: 1,
                commit: false,
              },
            ],
          }),
        )
      const { ports, requests } = portsFor((model, attempt) =>
        model === 'fixture/operator'
          ? operatorPlanOutput.schema.parse({
              ...work(),
              steps: attempt === 1 ? ['build'] : ['verify'],
            })
          : work(
              kind === 'escalated' && model === 'fixture/build' && attempt === 1
                ? { unresolved: [QUESTION] }
                : {},
            ),
      )
      const execute = (resume: boolean) =>
        runWorkflow(
          {
            prompt: 'Implement policy',
            config,
            runId: f.run.runId,
            resume,
            base: undefined,
            activities: undefined,
            lifecycle: undefined,
            models: undefined,
            commit: 'false',
            stream: false,
            trustLevel: '20',
            handoff: undefined,
            name: undefined,
          },
          [
            {
              name: 'work',
              strategy: 'serial',
              activities: kind === 'plan' ? ['operator'] : ['build', 'verify'],
            },
          ],
          ports,
          () => ({ provider: 'fixture', modelId: 'model' }),
          async () => false,
        )
      expect(await execute(false)).toBe(EXIT.WAITING)
      const before = requests().length
      const command = resumeCommand({
        engineer: () => 'alice',
        resume: () => ({
          started: true,
          command: 'fixture',
          reason: '',
          finished: execute(true),
        }),
      })
      const text = 'use the existing table, do not add one'
      // when
      const actual = await runDefinition(command, {
        env: {
          ...process.env,
          CRUST_CONFIG: config,
          CRUST_DATA_DIR: f.dir,
          CRUST_DB: f.run.tracer.dbPath,
        },
        cwd: f.dir,
        repositoryRoot: f.dir,
      })([f.run.runId, '--decision', 'reject', text])
      // then
      expect(actual.code).toBe(kind === 'plan' ? EXIT.WAITING : EXIT.SUCCESS)
      const after = requests().slice(before)
      expect(after.map((request) => request.model)).toEqual(
        kind === 'plan'
          ? ['fixture/operator']
          : ['fixture/build', 'fixture/verify'],
      )
      expect(after[0]?.prompt).toContain(
        '## The developer rejected your earlier work',
      )
      expect(after[0]?.prompt).toContain(text)
      if (kind === 'plan')
        expect(
          f.run.tracer.eventsNamed(f.run.runId, 'human_gate_open').at(-1)
            ?.activities,
        ).toEqual(['verify'])
      const action = f.run.tracer
        .eventsNamed(f.run.runId, 'engineer_action')
        .at(-1)
      expect(action).toMatchObject({
        action: 'reject',
        text,
        from: engineerName(),
        activity: kind === 'plan' ? 'operator' : 'build',
      })
      expect(typeof action?.at).toBe('string')
    },
  )

for (const kind of ['acceptance', 'delivery'] as const)
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given a real terminal workflow stopped for a person',
      `when the command rejects ${kind}`,
      'it should revise and re-review or refuse delivery without writing',
    ].join(', '),
    async () => {
      // given
      using f = acceptanceFixture(2, true, kind === 'delivery')
      if (kind === 'delivery') f.refusePush(true)
      expect(await f.execute()).toBe(EXIT.WAITING)
      const runDir = dirname(f.handoff)
      const steering = join(f.handoff, 'steering.md')
      const beforeSteering = existsSync(steering)
        ? readFileSync(steering, 'utf8')
        : ''
      const beforeRows = f.rows()
      const before = f.requests().length
      let resumed = false
      const command = resumeCommand({
        engineer: () => 'alice',
        resume: () => {
          resumed = true
          return {
            started: true,
            command: 'fixture',
            reason: '',
            finished: f.execute(true),
          }
        },
      })
      // when
      const result = await runDefinition(command, {
        env: {
          ...process.env,
          CRUST_CONFIG: f.config,
          CRUST_DATA_DIR: dirname(f.run.tracer.dbPath),
          CRUST_DB: f.run.tracer.dbPath,
        },
        cwd: dirname(f.config),
        repositoryRoot: dirname(f.config),
      })([
        f.runId,
        '--decision',
        'reject',
        'the retry path still drops the error',
      ])
      // then
      if (kind === 'delivery') {
        expect(result.code).toBe(2)
        expect(result.warned.join('\n')).toContain(
          'nothing was judged; fix what the error names and resume without --decision, or give --decision end',
        )
        expect(resumed).toBe(false)
        expect(f.rows()).toEqual(beforeRows)
        expect(existsSync(join(runDir, ENGINEER_ACTION_FILENAME))).toBe(false)
        expect(existsSync(steering) ? readFileSync(steering, 'utf8') : '').toBe(
          beforeSteering,
        )
        expect(f.run.tracer.eventsNamed(f.runId, 'developer_note')).toEqual([])
      } else {
        expect(resumed).toBe(true)
        expect(result.code).toBe(EXIT.WAITING)
        const after = f.requests().slice(before)
        expect(after[0]?.model).toBe('fixture/build')
        expect(after[0]?.prompt).toContain('## Blocking findings from review')
        expect(after[0]?.prompt).toContain(
          '- the retry path still drops the error',
        )
        expect(
          after.slice(1).some((request) => request.model === 'fixture/review'),
        ).toBe(true)
        expect(f.state()).not.toBe('fail')
        expect(
          f.run.tracer.eventsNamed(f.runId, 'engineer_action').at(-1),
        ).toMatchObject({ action: 'reject', activity: 'build' })
        expect(
          resolveWaits(f.run.tracer.dbPath, f.runId).at(-1)?.revises,
        ).toMatchObject({ activity: 'build', run: 'revise' })
      }
    },
  )
