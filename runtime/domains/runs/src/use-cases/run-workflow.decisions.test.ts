import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  activityRunParams,
  EXIT,
  operatorPlanOutput,
  RUN_END_STATUSES,
  type TDecision,
  type TRun,
} from '../../../../lib/contracts'
import { configText } from '../../../../testing/config-document'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import { appendSteering } from '../../../agents'
import { developerNote } from '../../../handoff'
import { readRunState } from '../../../trace'
import {
  gateFixture,
  portsFor,
  QUESTION,
  review,
  work,
} from './human-gate-fixture.test'
import { endedReason } from './run-terminal'
import { runWorkflow } from './run-workflow'
import { acceptanceFixture } from './run-workflow.acceptance.test'

for (const status of RUN_END_STATUSES) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given an acceptance wait`,
      `when ended as ${status} and resumed again`,
      `it should retain the status without work or delivery`,
    ].join(', '),
    async () => {
      // given
      using f = acceptanceFixture()
      expect(await f.execute()).toBe(EXIT.WAITING)
      const requests = f.requests().length
      const rows = f.run.tracer.activityRunsFor(f.runId).length
      const code =
        status === 'success'
          ? EXIT.SUCCESS
          : status === 'fail'
            ? EXIT.FAILED
            : EXIT.STOPPED
      f.run.tracer.event({
        run_id: f.runId,
        type: 'log',
        name: 'developer_note',
        payload: {
          label: 'end',
          status,
          from: 'person',
          at: 'now',
          note: '',
          recorded: '',
        },
      })
      // when
      const actual = await f.execute(true)
      const state = readRunState(f.run.tracer.dbPath, f.runId)
      // then
      expect(actual).toBe(code)
      expect(state?.status).toBe(status)
      expect(state?.ended?.status).toBe(status)
      expect(f.requests()).toHaveLength(requests)
      expect(f.created()).toBe(0)
      expect(
        f.run.tracer
          .activityRunsFor(f.runId)
          .slice(rows)
          .map((row) => ({ name: row.params.name, status: row.status })),
      ).toEqual([{ name: 'gh-pull-request', status: 'cancelled' }])
      expect(f.run.tracer.eventsNamed(f.runId, 'not_accepted')).toEqual([])
      if (status === 'success') {
        expect(state?.resume_from).toBeDefined()
        await expect(f.execute(true)).rejects.toThrow('finished successfully')
      } else expect(await f.execute(true)).toBe(code)
      expect(readRunState(f.run.tracer.dbPath, f.runId)?.status).toBe(status)
      expect(f.requests()).toHaveLength(requests)
      expect(f.created()).toBe(0)
    },
  )
}

const record = (run: TRun, decision: TDecision, text: string) => {
  const at = '2026-12-03T15:41:07.000Z'
  if (text !== '')
    appendSteering(
      run.contextHandoffDir,
      developerNote({ label: decision, note: text, from: 'Andrew Wright', at }),
    )
  run.tracer.event({
    run_id: run.runId,
    type: 'log',
    name: 'developer_note',
    payload: {
      label: decision,
      note: text,
      from: 'Andrew Wright',
      at,
      recorded: text === '' ? '' : join(run.contextHandoffDir, 'steering.md'),
    },
  })
}

for (const kind of ['escalated', 'plan'] as const)
  for (const decision of ['approve', 'answer', 'end'] as const)
    test(
      [
        'given a run',
        `when ${decision} settles ${kind}`,
        'it should continue the chosen work with context or end without invoking an agent',
      ].join(', '),
      async () => {
        // given
        using f = gateFixture()
        const { run } = f
        const names =
          kind === 'plan' ? ['build', 'verify', 'review'] : ['build', 'verify']
        const config = f.configPath()
        if (kind === 'plan')
          writeFileSync(
            config,
            configText({
              ...run.cfg,
              planners: [
                {
                  name: 'operator',
                  model: 'fixture/operator',
                  purpose: 'Choose the chain',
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
            ? operatorPlanOutput.schema.parse({ ...work(), steps: names })
            : model === 'fixture/review'
              ? review({ approved: true, blocking: [], findings: [] })
              : work(
                  kind === 'escalated' &&
                    model === 'fixture/build' &&
                    (attempt === 1 || decision === 'approve')
                    ? { unresolved: [QUESTION] }
                    : {},
                ),
        )
        const args = {
          imports: [],
          prompt: 'Implement the retention policy',
          config,
          runId: run.runId,
          base: undefined,
          resume: false,
          activities: undefined,
          lifecycle: undefined,
          models: undefined,
          commit: 'false',
          stream: false,
          trustLevel: kind === 'plan' ? '20' : '50',
          handoff: undefined,
          name: undefined,
        }
        const execute = (resume: boolean) =>
          runWorkflow(
            { ...args, resume },
            [
              {
                name: 'work',
                strategy: 'serial',
                activities: kind === 'plan' ? ['operator'] : names,
              },
            ],
            ports,
            () => ({ provider: 'fixture', modelId: 'model' }),
            async () => false,
          )
        if (kind === 'escalated')
          expect(await execute(false)).toBe(EXIT.WAITING)
        else {
          // A plan wait has already persisted the successful operator and its chosen chain.
          const chosen = operatorPlanOutput.schema.parse({
            ...work(),
            steps: names,
          })
          const seq = run.nextSeq()
          const row = {
            activity_run_id: `${run.runId}_${String(seq).padStart(2, '0')}_operator`,
            run_id: run.runId,
            seq,
            params: activityRunParams({
              name: 'operator',
              kind: 'agent',
              owner: 'operator',
              description: 'Choose the chain',
            }),
            status: 'success' as const,
            error: undefined,
            started_at: '2026-12-03T15:40:00Z',
            ended_at: '2026-12-03T15:40:01Z',
          }
          run.recordActivityRun(row)
          run.tracer.activityRunUpsert(row)
          run.tracer.envelopeRow(
            row,
            'operator',
            'OperatorPlanOutput',
            JSON.stringify(chosen),
            true,
          )
          mkdirSync(join(run.sessionDir, 'operator'), { recursive: true })
          writeFileSync(
            join(run.sessionDir, 'operator', 'envelope.json'),
            JSON.stringify({
              agent_name: 'operator',
              purpose: 'Choose the chain',
              output_type: 'OperatorPlanOutput',
              ...chosen,
            }),
          )
          run.tracer.event({
            run_id: run.runId,
            type: 'log',
            name: 'human_gate_open',
            payload: { kind, activity: 'operator', activities: names },
          })
          run.tracer.sessionWaiting(run.runId)
        }
        expect(
          run.tracer.eventsNamed(run.runId, 'human_gate_open').at(-1)?.kind,
        ).toBe(kind)
        if (kind === 'plan')
          expect(
            run.tracer.eventsNamed(run.runId, 'human_gate_open').at(-1)
              ?.activities,
          ).toEqual(names)
        const before = requests().length
        const text =
          decision === 'answer' ? 'The retention window is 90 days.' : ''
        record(run, decision, text)
        // when
        const code = await execute(true)
        // then
        const after = requests().slice(before)
        expect(code).toBe(decision === 'end' ? EXIT.FAILED : EXIT.SUCCESS)
        expect(readRunState(run.tracer.dbPath, run.runId)?.status).toBe(
          decision === 'end' ? 'fail' : 'success',
        )
        expect(after.map((request) => request.model)).toEqual(
          decision === 'end' ? [] : names.map((name) => `fixture/${name}`),
        )
        if (decision === 'answer')
          for (const request of after) {
            expect(request.prompt).toContain(
              '## answer — Andrew Wright, 2026-12-03T15:41:07Z',
            )
            expect(request.prompt).toContain(text)
          }
        if (decision === 'approve')
          expect(existsSync(join(run.contextHandoffDir, 'steering.md'))).toBe(
            false,
          )
        if (kind === 'escalated' && decision !== 'end')
          expect(
            run.tracer.eventsNamed(run.runId, 'human_gate_open'),
          ).toHaveLength(1)
      },
    )

for (const decision of ['approve', 'answer', 'end'] as const)
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given an acceptance wait',
      `when choosing ${decision}`,
      'it should deliver as accepted or cancel with the person name',
    ].join(', '),
    async () => {
      // given
      using f = acceptanceFixture()
      expect(await f.execute()).toBe(EXIT.WAITING)
      const at = '2026-12-03T15:41:07.000Z'
      if (decision === 'answer')
        appendSteering(
          f.handoff,
          developerNote({
            label: decision,
            from: 'Andrew Wright',
            at,
            note: 'ship with the findings',
          }),
        )
      f.run.tracer.event({
        run_id: f.runId,
        type: 'log',
        name: 'developer_note',
        payload: {
          label: decision,
          from: 'Andrew Wright',
          at,
          note: decision === 'answer' ? 'ship with the findings' : '',
          recorded: '',
        },
      })
      // when
      const code = await f.execute(true)
      // then
      expect(code).toBe(decision === 'end' ? EXIT.FAILED : EXIT.SUCCESS)
      expect(f.created()).toBe(decision === 'end' ? 0 : 1)
      if (decision === 'end')
        expect(
          f.run.tracer.eventsNamed(f.runId, 'terminal_cancelled').at(-1)
            ?.reason,
        ).toBe(endedReason('Andrew Wright'))
      else
        expect(
          f.run.tracer.eventsNamed(f.runId, 'human_accepted').at(-1),
        ).toMatchObject({ decision, from: 'Andrew Wright' })
      if (decision === 'answer')
        expect(readFileSync(join(f.handoff, 'steering.md'), 'utf8')).toContain(
          'ship with the findings',
        )
    },
  )

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a delivery wait',
    'when choosing end',
    'it should cancel without delivering and finish failed',
  ].join(', '),
  async () => {
    // given
    using f = acceptanceFixture()
    expect(await f.execute()).toBe(EXIT.WAITING)
    f.run.tracer.event({
      run_id: f.runId,
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'delivery', activity: 'gh-pull-request' },
    })
    f.run.tracer.event({
      run_id: f.runId,
      type: 'log',
      name: 'developer_note',
      payload: {
        label: 'end',
        from: 'Andrew Wright',
        at: 'now',
        note: '',
        recorded: '',
      },
    })
    // when
    const code = await f.execute(true)
    // then
    expect(code).toBe(EXIT.FAILED)
    expect(f.state()).toBe('fail')
    expect(f.created()).toBe(0)
    expect(
      f.run.tracer.eventsNamed(f.runId, 'terminal_cancelled').at(-1)?.reason,
    ).toBe(endedReason('Andrew Wright'))
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given approval before acceptance opens',
    'when the later acceptance wait has no decision',
    'it should stay waiting without delivery',
  ].join(', '),
  async () => {
    // given
    using f = acceptanceFixture()
    f.run.tracer.event({
      run_id: f.runId,
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'escalated' },
    })
    f.run.tracer.event({
      run_id: f.runId,
      type: 'log',
      name: 'developer_note',
      payload: {
        label: 'approve',
        from: 'person',
        at: 'now',
        note: '',
        recorded: '',
      },
    })
    expect(await f.execute()).toBe(EXIT.WAITING)
    // when
    const code = await f.execute(true)
    // then
    expect(code).toBe(EXIT.WAITING)
    expect(f.state()).toBe('waiting')
    expect(f.created()).toBe(0)
  },
)
