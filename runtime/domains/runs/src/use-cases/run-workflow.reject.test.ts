import { expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { writePendingEngineerAction } from '../../../../../lib/engineer-actions'
import {
  resolveRunDirectory,
  sessionsDirIn,
} from '../../../../../lib/run-directories'
import type { TStage } from '../../../../lib/contracts'
import {
  EXIT,
  operatorPlanOutput,
  pullRequestOutput,
} from '../../../../lib/contracts'
import { configText } from '../../../../testing/config-document'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import type { TDeliveryPorts } from '../../../activities'
import { readRunState, resolveWaits } from '../../../trace'
import {
  gateFixture,
  portsFor,
  QUESTION,
  review,
  work,
} from './human-gate-fixture.test'
import { rejectTarget, sendBackForReject } from './reject-run'
import { runWorkflow } from './run-workflow'
import { acceptanceFixture } from './run-workflow.acceptance.test'

const text = 'Repair the retry'
const record = (
  run: ReturnType<typeof gateFixture>['run'],
  runId: string,
  decision: 'reject' | 'approve' | 'end',
  note = text,
) => {
  const wait = resolveWaits(run.tracer.dbPath, runId).at(-1)
  const target = wait === undefined ? undefined : rejectTarget(wait)
  if (decision === 'reject' && target !== undefined)
    sendBackForReject({ now: () => '2026-12-03T12:00:00Z' })({
      dbPath: run.tracer.dbPath,
      runId,
      activityRuns: readRunState(run.tracer.dbPath, runId)?.activityRuns ?? [],
      target,
      note,
    })
  run.tracer.event({
    run_id: runId,
    type: 'log',
    name: 'developer_note',
    payload: {
      label: decision,
      note,
      from: 'alice',
      at: '2026-12-03T12:00:00Z',
    },
  })
}

// The planner adapter drops the agent port; do not launch a live agent in this test.
for (const kind of ['escalated', 'plan'] as const)
  test.skipIf(kind === 'plan')(
    [
      'given a waiting workflow',
      `when rejecting ${kind} and then approving any new plan`,
      'it should rerun the target before only the new chain',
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
              kind === 'escalated' && model === 'fixture/build'
                ? {
                    unresolved: [
                      { ...QUESTION, provisional_answer: 'Keep existing' },
                    ],
                  }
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
      record(f.run, f.run.runId, 'reject', kind === 'escalated' ? '' : text)
      const runDir = resolveRunDirectory({
        dbPath: f.run.tracer.dbPath,
        sessionsDir: sessionsDirIn(f.dir),
      })(f.run.runId)
      writePendingEngineerAction(runDir)({
        action: 'reject',
        activity: kind === 'plan' ? 'operator' : 'build',
        text: kind === 'escalated' ? '' : text,
        at: new Date().toISOString(),
      })
      const before = requests().length
      // when
      const actual = await execute(true)
      // then
      const after = requests().slice(before)
      expect(
        f.run.tracer.eventsNamed(f.run.runId, 'engineer_action').at(-1),
      ).toMatchObject({
        action: 'reject',
        activity: kind === 'plan' ? 'operator' : 'build',
      })
      expect(after[0]?.prompt).toContain(
        '## The developer rejected your earlier work',
      )
      if (kind === 'escalated') {
        expect(actual).toBe(EXIT.SUCCESS)
        expect(after[0]?.prompt).toContain('Adopt the `provisional_answer`')
        expect(after.map((request) => request.model)).toEqual([
          'fixture/build',
          'fixture/verify',
        ])
        expect(resolveWaits(f.run.tracer.dbPath, f.run.runId)).toHaveLength(1)
      } else {
        expect(actual).toBe(EXIT.WAITING)
        expect(after.map((request) => request.model)).toEqual([
          'fixture/operator',
        ])
        expect(after[0]?.prompt).toContain(text)
        expect(
          f.run.tracer.eventsNamed(f.run.runId, 'human_gate_open').at(-1)
            ?.activities,
        ).toEqual(['verify'])
        record(f.run, f.run.runId, 'approve', '')
        expect(await execute(true)).toBe(EXIT.SUCCESS)
        expect(
          requests()
            .slice(before)
            .map((request) => request.model),
        ).toEqual(['fixture/operator', 'fixture/verify'])
      }
    },
  )

const delivery: TDeliveryPorts = {
  defaultBranch: () => '',
  isRepo: () => true,
  branch: () => 'topic',
  pushDefault: () => '',
  remotes: () => [],
  remoteExists: () => true,
  baseRef: () => 'main',
  commitsAhead: () => 1,
  push: () => {},
  forge: {
    authenticated: () => true,
    whoami: () => 'tester',
    find: () => '',
    create: () => 'https://github.com/example/repo/pull/270',
    update: () => '',
  },
}

for (const approved of [true, false])
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given an acceptance wait after exhausting one writer attempt',
      `when rejecting and reviews ${approved ? 'approve' : 'still reject'}`,
      'it should charge one revision and either deliver or wait again without ending rejected',
    ].join(', '),
    async () => {
      // given
      using f = acceptanceFixture(1)
      expect(await f.execute()).toBe(EXIT.WAITING)
      record(f.run, f.runId, 'reject')
      const { ports, requests } = portsFor((model) =>
        model === 'fixture/review'
          ? review(
              approved ? { approved: true, blocking: [], findings: [] } : {},
            )
          : model === 'fixture/delivery'
            ? pullRequestOutput.schema.parse({
                ...work(),
                title: 'Deliver',
                body: 'Completed work',
              })
            : work({ changed_files: [f.config] }),
      )
      const plan: readonly TStage[] = [
        { name: 'work', strategy: 'serial', activities: ['build', 'review'] },
        {
          name: 'deliver',
          strategy: 'serial',
          activities: ['gh-pull-request'],
        },
      ]
      // when
      const actual = await runWorkflow(
        {
          prompt: 'Implement issue #119',
          config: f.config,
          runId: f.runId,
          resume: true,
          base: undefined,
          activities: undefined,
          lifecycle: undefined,
          models: undefined,
          commit: undefined,
          stream: false,
          trustLevel: undefined,
          handoff: undefined,
          name: undefined,
        },
        plan,
        ports,
        () => ({ provider: 'fixture', modelId: 'model' }),
        async () => false,
        delivery,
      )
      // then
      expect(actual).toBe(approved ? EXIT.SUCCESS : EXIT.WAITING)
      expect(requests().map((request) => request.model)).toEqual(
        approved
          ? ['fixture/build', 'fixture/review', 'fixture/delivery']
          : ['fixture/build', 'fixture/review'],
      )
      expect(requests()[0]?.prompt).toContain(`- ${text}`)
      expect(requests()[0]?.prompt).toContain(
        '## Blocking findings from review',
      )
      expect(f.gates()).toHaveLength(approved ? 1 : 2)
      if (!approved)
        expect(f.gates().at(-1)?.detail).toContain(
          'has used all 1 of its attempts',
        )
      expect(f.state()).not.toBe('fail')
    },
  )

test.skipIf(SKIP_INTEGRATION)(
  [
    'given an acceptance wait',
    'when ending instead of rejecting',
    'it should finish not accepted with no revision or delivery',
  ].join(', '),
  async () => {
    // given
    using f = acceptanceFixture(1)
    expect(await f.execute()).toBe(EXIT.WAITING)
    record(f.run, f.runId, 'end', '')
    const before = f.requests().length
    // when
    const actual = await f.execute(true)
    // then
    expect(actual).toBe(EXIT.FAILED)
    expect(f.requests()).toHaveLength(before)
    expect(f.created()).toBe(0)
  },
)
