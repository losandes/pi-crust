import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TActivityContext, TRun, TUnit } from '../../../../lib/contracts'
import {
  contextEnvelopeSchema,
  crustConfigSchema,
} from '../../../../lib/contracts'
import { fakeActivity, runWithTracer } from '../../../../testing/fake-activity'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../../../testing/terminal-capture'
import { attemptLedger } from './attempts'
import { runUnits } from './run-activities'

const aRun = (resume?: ReadonlySet<string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-activities-attempts-'))
  const cfg = crustConfigSchema.parse({
    defaults: { data_dir: join(dir, 'runtime') },
    observability: {},
    agents: [],
  })
  const run = runWithTracer(dir, cfg, resume)

  return {
    run,
    dispose: () => {
      run.tracer.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

const envelope = (activity = '', because = '') =>
  contextEnvelopeSchema.parse({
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
    regress_to: { activity, because },
  })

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

test(
  [
    'given plan at budget two @SC4',
    'when build asks for a third execution',
    'it should refuse with the same complete account in the event and console',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const plan = {
      ...fakeActivity('plan', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 2,
    }
    const build = {
      ...fakeActivity('build', [
        { kind: 'accepted', envelope: envelope('plan', 'still wrong') },
      ]),
      attempts: 2,
    }
    const account = [
      "'plan' has used all 2 of its attempts:",
      '  1. first attempt',
      "  2. sent back by 'build': still wrong",
      "asked for another: sent back by 'build': still wrong",
    ].join('\n')
    try {
      // when
      await runUnits({
        run,
        units: [unit('plan', [plan]), unit('build', [build])],
        start: contextFor(run),
        ledger,
      })
      // then
      expect(
        run.tracer.eventsNamed(run.runId, 'regression_exhausted'),
      ).toMatchObject([
        {
          kind: 'chosen',
          attempts: 2,
          spent: ledger.causes('plan'),
          reason: account,
        },
      ])
      expect(terminalOutput()).toContain(account.replace(/\s+/g, ' '))
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given a seeded ledger already at the budget',
    'when entering a Unit for the first time',
    'it should still execute once',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger(['plan'])
    const plan = fakeActivity('plan', [
      { kind: 'accepted', envelope: envelope() },
    ])
    try {
      // when
      await runUnits({
        run,
        units: [unit('plan', [plan])],
        start: contextFor(run),
        ledger,
      })
      // then
      expect(run.activityRuns()).toHaveLength(1)
      expect(ledger.spent('plan')).toBe(2)
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given plan build and review @SC5',
    'when review returns to plan',
    'it should account for build as downstream of the return',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const plan = {
      ...fakeActivity('plan', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 2,
    }
    const build = {
      ...fakeActivity('build', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 2,
    }
    const review = fakeActivity('review', [
      { kind: 'accepted', envelope: envelope('plan', 'new evidence') },
      { kind: 'accepted', envelope: envelope() },
    ])
    try {
      // when
      await runUnits({
        run,
        units: [
          unit('plan', [plan]),
          unit('build', [build]),
          unit('review', [review]),
        ],
        start: contextFor(run),
        ledger,
      })
      // then
      expect(ledger.causes('build')).toEqual([
        'first attempt',
        "executed again because the run returned to 'plan'",
      ])
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given code-review has executed twice @SC3',
    'when a failed deliver task returns to build',
    'it should rebuild before refusing the downstream third review',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const build = {
      ...fakeActivity('build', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 2,
    }
    const review = fakeActivity('code-review', [
      {
        kind: 'violates',
        envelope: envelope(),
        violations: ['review gate failed'],
      },
      { kind: 'accepted', envelope: envelope() },
    ])
    try {
      // when
      const actual = await runUnits({
        run,
        units: [unit('build', [build]), unit('review', [review])],
        start: contextFor(run),
        ledger,
        moments: {
          before: async () => ({ kind: 'pass' }),
          after: async () => new Map(),
          deliver: async () => ({
            kind: 'fail',
            moment: 'deliver',
            tasks: ['verify'],
            violations: ['verify failed'],
            writer: {
              instance: 'build',
              activity: 'build',
              activityRunId:
                run
                  .activityRuns()
                  .findLast((one) => one.params.name === 'build')
                  ?.activity_run_id ?? '',
            },
          }),
        },
      })
      // then
      expect(ledger.spent('build')).toBe(2)
      expect(
        run.activityRuns().filter((one) => one.params.name === 'code-review'),
      ).toHaveLength(2)
      expect(ledger.spent('code-review')).toBe(2)
      expect(actual.outcomes.at(-1)).toEqual({
        activity: 'attempts:code-review',
        accepted: false,
      })
      expect(
        run.tracer.eventsNamed(run.runId, 'activities_cancelled')[0]?.because,
      ).toBe(
        ledger.refusal(
          'code-review',
          2,
          "executed again because the run returned to 'build'",
        )?.account,
      )
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

const unit = (name: string, activities: TUnit['activities']): TUnit => ({
  stage: name,
  strategy: 'serial',
  activities,
  endsStage: true,
})

test(
  [
    'given a plan with three attempts @SC1 @SC5',
    'when build requests two returns and then accepts',
    'it should execute each Activity three times and charge each execution once',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const plan = {
      ...fakeActivity('plan', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 3,
    }
    const build = {
      ...fakeActivity('build', [
        { kind: 'accepted', envelope: envelope('plan', 'first reason') },
        { kind: 'accepted', envelope: envelope('plan', 'second reason') },
        { kind: 'accepted', envelope: envelope() },
      ]),
      attempts: 3,
    }

    try {
      // when
      const actual = await runUnits({
        run,
        units: [unit('plan', [plan]), unit('build', [build])],
        start: contextFor(run),
        ledger,
      })

      // then
      expect(actual.outcomes.map((one) => one.activity)).toEqual([
        'plan',
        'build',
        'plan',
        'build',
        'plan',
        'build',
      ])
      expect(ledger.causes('plan')).toEqual([
        'first attempt',
        "sent back by 'build': first reason",
        "sent back by 'build': second reason",
      ])
      expect(ledger.spent('build')).toBe(3)
      expect(ledger.causes('build')).toEqual([
        'first attempt',
        "executed again because the run returned to 'plan'",
        "executed again because the run returned to 'plan'",
      ])
      expect(run.tracer.eventsNamed(run.runId, 'regression')).toHaveLength(2)
      expect(
        run.tracer.eventsNamed(run.runId, 'regression_exhausted'),
      ).toHaveLength(0)
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given a plan with three attempts @SC1 @SC2 @SC4 @SC5',
    'when build requests a return on every execution',
    'it should honour two returns and refuse the request for a fourth execution',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const plan = {
      ...fakeActivity('plan', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 3,
    }
    const build = {
      ...fakeActivity('build', [
        { kind: 'accepted', envelope: envelope('plan', 'needs another plan') },
      ]),
      attempts: 3,
    }

    try {
      // when
      const actual = await runUnits({
        run,
        units: [unit('plan', [plan]), unit('build', [build])],
        start: contextFor(run),
        ledger,
      })

      // then
      expect(
        run.activityRuns().filter((one) => one.params.name === 'plan'),
      ).toHaveLength(3)
      expect(run.tracer.eventsNamed(run.runId, 'regression')).toHaveLength(2)
      const exhausted = run.tracer.eventsNamed(
        run.runId,
        'regression_exhausted',
      )
      expect(exhausted).toHaveLength(1)
      expect(exhausted.at(0)).toMatchObject({
        attempts: 3,
        spent: [
          'first attempt',
          "sent back by 'build': needs another plan",
          "sent back by 'build': needs another plan",
        ],
      })
      expect(exhausted.at(0)?.reason).toContain(
        "'plan' has used all 3 of its attempts:",
      )
      expect(ledger.spent('plan')).toBe(3)
      expect(actual.outcomes.at(-1)).toEqual({
        activity: 'build',
        accepted: false,
      })
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given a plan with one attempt @SC1 @SC4',
    'when build requests a return after plan has executed',
    'it should refuse without executing or charging plan again',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const plan = {
      ...fakeActivity('plan', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 1,
    }
    const build = {
      ...fakeActivity('build', [
        { kind: 'accepted', envelope: envelope('plan', 'needs another plan') },
      ]),
      attempts: 2,
    }

    try {
      // when
      await runUnits({
        run,
        units: [unit('plan', [plan]), unit('build', [build])],
        start: contextFor(run),
        ledger,
      })

      // then
      expect(
        run.activityRuns().filter((one) => one.params.name === 'plan'),
      ).toHaveLength(1)
      expect(run.tracer.eventsNamed(run.runId, 'regression')).toHaveLength(0)
      const exhausted = run.tracer.eventsNamed(
        run.runId,
        'regression_exhausted',
      )
      expect(exhausted).toHaveLength(1)
      expect(exhausted.at(0)?.reason).toContain(
        "'plan' has used all 1 of its attempts:",
      )
      expect(ledger.causes('plan')).toEqual(['first attempt'])
      expect(ledger.causes('build')).toEqual(['first attempt'])
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given build and review with two attempts each @SC2 @SC5',
    'when review returns to build because the design cannot work',
    'it should report two build entries with the real return cause',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const build = {
      ...fakeActivity('build', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 2,
    }
    const review = {
      ...fakeActivity('review', [
        {
          kind: 'accepted',
          envelope: envelope('build', 'the design cannot work'),
        },
        { kind: 'accepted', envelope: envelope() },
      ]),
      attempts: 2,
    }

    try {
      // when
      await runUnits({
        run,
        units: [unit('build', [build]), unit('review', [review])],
        start: contextFor(run),
        ledger,
      })

      // then
      expect(ledger.causes('build')).toEqual([
        'first attempt',
        "sent back by 'review': the design cannot work",
      ])
      expect(ledger.causes('review')).toEqual([
        'first attempt',
        "executed again because the run returned to 'build'",
      ])
      expect(ledger.spent('review')).toBe(2)
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given a resumed run that replays plan @SC2 @SC4',
    'when build requests one return to plan',
    'it should charge only the executed return with its real cause',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun(new Set(['plan']))
    const ledger = attemptLedger()
    const plan = {
      ...fakeActivity('plan', [{ kind: 'accepted', envelope: envelope() }]),
      attempts: 2,
    }
    const build = {
      ...fakeActivity('build', [
        {
          kind: 'accepted',
          envelope: envelope('plan', 'the probe disproved it'),
        },
        { kind: 'accepted', envelope: envelope() },
      ]),
      attempts: 2,
    }

    try {
      // when
      await runUnits({
        run,
        units: [unit('plan', [plan]), unit('build', [build])],
        start: contextFor(run),
        ledger,
      })

      // then
      expect(ledger.causes('plan')).toEqual([
        "sent back by 'build': the probe disproved it",
      ])
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given build with two attempts and no design in the chain @SC4',
    'when build requests a return to design',
    'it should refuse without charging any Activity for the request',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const build = {
      ...fakeActivity('build', [
        { kind: 'accepted', envelope: envelope('design', 'needs a design') },
      ]),
      attempts: 2,
    }

    try {
      // when
      await runUnits({
        run,
        units: [unit('build', [build])],
        start: contextFor(run),
        ledger,
      })

      // then
      expect(
        run.tracer.eventsNamed(run.runId, 'regression_refused'),
      ).toHaveLength(1)
      expect(ledger.causes('build')).toEqual(['first attempt'])
      expect(ledger.spent('design')).toBe(0)
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)

test(
  [
    'given a plan with three attempts @SC3',
    'when a return to plan fails its gate and then succeeds on retry',
    'it should resolve after spending the shared budget once per execution',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    const { run, dispose } = aRun()
    const ledger = attemptLedger()
    const plan = {
      ...fakeActivity('plan', [
        { kind: 'accepted', envelope: envelope() },
        {
          kind: 'violates',
          envelope: envelope(),
          violations: ['suite: exit 1'],
        },
        { kind: 'accepted', envelope: envelope() },
      ]),
      attempts: 3,
    }
    const build = {
      ...fakeActivity('build', [
        {
          kind: 'accepted',
          envelope: envelope('plan', 'the probe disproved it'),
        },
        { kind: 'accepted', envelope: envelope() },
      ]),
      attempts: 2,
    }

    try {
      // when
      const actual = await runUnits({
        run,
        units: [unit('plan', [plan]), unit('build', [build])],
        start: contextFor(run),
        ledger,
      })

      // then
      expect(ledger.causes('plan')).toHaveLength(3)
      expect(ledger.causes('plan').at(0)).toBe('first attempt')
      expect(ledger.causes('plan').at(1)).toBe(
        "sent back by 'build': the probe disproved it",
      )
      expect(ledger.causes('plan').at(2)).toContain('gate failure')
      expect(ledger.causes('plan').at(2)).toContain('suite: exit 1')
      expect(actual.outcomes.at(-1)).toEqual({
        activity: 'build',
        accepted: true,
      })
    } finally {
      dispose()
      restoreTerminal()
    }
  },
)
