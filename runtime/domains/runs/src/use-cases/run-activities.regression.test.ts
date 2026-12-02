/**
 * `runUnits` deciding a regression requested alongside `status: 'fail'`.
 *
 * `executeAgent` returns such an envelope instead of throwing, so the chain
 * is what honours or refuses the request. No agent is spawned.
 */

import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  TActivityContext,
  TEnvelopeBase,
  TRun,
  TUnit,
} from '../../../../lib/contracts'
import { crustConfigSchema } from '../../../../lib/contracts'
import { fakeActivity, runWithTracer } from '../../../../testing/fake-activity'
import {
  restoreTerminal,
  silenceTerminal,
} from '../../../../testing/terminal-capture'
import { runUnits } from './run-activities'

const aRun = (): TRun => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-activities-regression-'))
  const cfg = crustConfigSchema.parse({
    defaults: { data_dir: join(dir, 'runtime') },
    observability: {},
    agents: [],
  })

  return runWithTracer(dir, cfg)
}

const contextEnvelope = (
  overrides: Readonly<Partial<Record<string, unknown>>> = {},
): TEnvelopeBase =>
  ({
    status: 'success',
    summary: '',
    artifacts: [],
    notes_for_next_agent: '',
    facts: [],
    decisions: [],
    assumptions: [],
    unresolved: [],
    risks: [],
    objective_met: { met: true, evidence: 'fixture' },
    regress_to: { activity: '', because: '' },
    ...overrides,
  }) as unknown as TEnvelopeBase

const contextFor = (run: TRun): TActivityContext => ({
  run,
  prompt: 'x',
  previous: undefined,
  previousStep: undefined,
  upstream: [],
  cohort: [],
  outcomes: [],
  feedback: [],
})

const unit = (name: string, activities: TUnit['activities']): TUnit => ({
  stage: name,
  strategy: 'serial',
  activities,
  endsStage: true,
})

test(
  [
    'given use-cases/run-activities::runUnits (fakeActivity)',
    "when a stage reports status: 'fail' and asks to go back to an earlier one",
    'it should honour the regression rather than end the run',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const run = aRun()
    const plan = fakeActivity('plan', [
      { kind: 'accepted', envelope: contextEnvelope({ summary: 'plan one' }) },
      { kind: 'accepted', envelope: contextEnvelope({ summary: 'plan two' }) },
    ])
    const build = fakeActivity('build', [
      {
        kind: 'accepted',
        envelope: contextEnvelope({
          status: 'fail',
          regress_to: { activity: 'plan', because: 'the probe disproved it' },
        }),
      },
      { kind: 'accepted', envelope: contextEnvelope({ summary: 'built' }) },
    ])

    try {
      // when
      const actual = await runUnits({
        run,
        units: [unit('discover', [plan]), unit('deliver', [build])],
        start: contextFor(run),
      })

      // then
      expect(actual.outcomes.map((one) => one.activity)).toEqual([
        'plan',
        'build',
        'plan',
        'build',
      ])
      expect(run.tracer.eventsNamed(run.runId, 'regression').at(0)).toEqual({
        from: 'build',
        to: 'plan',
        because: 'the probe disproved it',
        instance: 'plan',
        kind: 'chosen',
      })
    } finally {
      restoreTerminal()
    }
  },
)

test(
  [
    'given use-cases/run-activities::runUnits (fakeActivity)',
    "when a stage reports status: 'fail' and its regression is refused",
    'it should record the stage as failed',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const run = aRun()
    const build = fakeActivity('build', [
      {
        kind: 'accepted',
        envelope: contextEnvelope({
          status: 'fail',
          regress_to: { activity: 'plan', because: 'missing from this chain' },
        }),
      },
    ])

    try {
      // when
      const actual = await runUnits({
        run,
        units: [unit('deliver', [build])],
        start: contextFor(run),
      })

      // then
      expect(actual.outcomes.at(-1)).toEqual({
        activity: 'build',
        accepted: false,
      })
      expect(
        run.activityRuns().find((one) => one.params.name === 'build')?.status,
      ).toBe('fail')
    } finally {
      restoreTerminal()
    }
  },
)
