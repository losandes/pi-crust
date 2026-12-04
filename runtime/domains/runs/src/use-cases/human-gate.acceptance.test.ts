import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { EXIT } from '../../../../lib/contracts'
import { terminalOutput } from '../../../../testing/terminal-capture'
import { renderDecisionRequest, writeDecisionRequest } from './human-gate'
import { gateFixture } from './human-gate-fixture.test'
import { finishWaiting } from './run-activity-run'

test(
  [
    'given an acceptance gate with a settled dispute reason',
    'when the request and waiting console options are rendered',
    'it should explain acceptance and cancellation rather than promise another revise round',
  ].join(', '),
  () => {
    // given
    using fixture = gateFixture()
    const { run } = fixture
    const reason = {
      kind: 'acceptance' as const,
      activity: 'gh-pull-request',
      detail: 'Deadlocked — see handoff/disputes.md',
    }

    const request = writeDecisionRequest(
      run.contextHandoffDir,
      reason,
      run.runId,
    )
    run.tracer.event({
      run_id: run.runId,
      type: 'log',
      name: 'human_gate_open',
      payload: reason,
    })

    // when
    const rendered = renderDecisionRequest(reason, run.runId)
    const exit = finishWaiting(run, request)

    // then
    expect(exit).toBe(EXIT.WAITING)
    expect(readFileSync(request, 'utf8')).toBe(rendered)
    expect(rendered).toContain(reason.detail)
    expect(rendered).toContain(
      'approve keeps going; answer keeps going using this context; end stops.',
    )
    const output = terminalOutput()
    expect(output).toContain('--decision approve')
    expect(output).toContain('--decision answer')
    expect(output).toContain('--decision end')
    expect(output).toContain('no pull request is opened')
  },
)
