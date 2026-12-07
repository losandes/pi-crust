import { expect, test } from 'bun:test'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  TActivityContext,
  TEnvelopeBase,
  TRun,
  TStage,
} from '../../../../lib/contracts'
import {
  buildOutputSchema,
  crustConfigSchema,
  planOutputSchema,
  reviewOutputSchema,
  WARNING_EVENT,
} from '../../../../lib/contracts'
import { runWithTracer } from '../../../../testing/fake-activity'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../../../testing/terminal-capture'
import type { TAgentPorts } from '../../../activities'
import { runnableActivities } from '../../../activities'
import { emptyUsage } from '../../../agents'
import { readLedger, roundRecord, writeLedger } from '../../../gates'
import { asSingleStage, unitsFrom } from '../../../planning'
import { observationsIn } from '../../../policy'
import type { TAttemptLedger } from './attempts'
import { attemptLedger } from './attempts'
import { reviseActivity } from './revise-loop'
import type { TWaiting } from './run-activities'
import { reviewBoundaries, runReviewSegments } from './run-review-segments'

const CONTEXT = {
  status: 'success',
  facts: [],
  decisions: [],
  assumptions: [],
  unresolved: [],
  risks: [],
  objective_met: { met: true, evidence: 'fixture' },
  regress_to: { activity: '', because: '' },
}

const plan = (attempt: number, disputed = false) =>
  planOutputSchema.parse({
    ...CONTEXT,
    summary: `plan v${attempt}`,
    changed_files: disputed ? [] : ['handoff/plan.md'],
    disputes: disputed
      ? [{ finding: 'name the files', evidence: 'plan.md:12' }]
      : [],
  })

const work = (summary: string) =>
  buildOutputSchema.parse({
    ...CONTEXT,
    summary,
    changed_files: ['src/work.ts'],
  })

const verdict = (approved: boolean, finding = 'name the files') =>
  reviewOutputSchema.parse({
    ...CONTEXT,
    approved,
    findings: approved
      ? []
      : [
          {
            requirement: finding,
            met: false,
            severity: 'major',
            evidence: 'plan.md:10',
          },
        ],
    blocking: approved ? [] : [finding],
  })

const fixtureWith = (
  response: (name: string, attempt: number) => TEnvelopeBase,
  options: Readonly<{
    hold?: (name: string, attempt: number) => Promise<void>
    writes?: Readonly<Record<string, readonly string[]>>
    documents?: Readonly<Record<string, string>>
  }> = {},
) => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-review-segments-'))
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src/work.ts'), 'export const built = true\n')
  const entries = [
    { name: 'plan', output: 'planOutput', attempts: 3 },
    { name: 'plan-comprehension', output: 'reviewOutput', attempts: 3 },
    { name: 'plan-readiness', output: 'reviewOutput', attempts: 3 },
    { name: 'build', output: 'buildOutput' },
    { name: 'test', output: 'buildOutput' },
    { name: 'code-review', output: 'reviewOutput' },
    { name: 'brief', output: 'genericOutput' },
  ].map((entry) => ({
    ...entry,
    model: `fixture/${entry.name}`,
    purpose: `Exercise ${entry.name} against the preceding work`,
    prompts: entry.name,
    writes: options.writes?.[entry.name] ?? [],
  }))
  const created = runWithTracer(
    dir,
    crustConfigSchema.parse({
      defaults: { data_dir: join(dir, 'data') },
      observability: {},
      activities: entries,
      agents: entries,
    }),
  )
  const run = { ...created, repoRoot: dir, vcsRoot: dir }
  run.tracer.sessionStart(run.runId, 'tester', 'compose')
  const attempts = new Map<string, number>()
  let calls: readonly string[] = []
  let prompts: readonly string[] = []
  let log: readonly string[] = []
  let tree: Readonly<Record<string, string>> = {}
  let renders: readonly Readonly<{
    path: string
    variables: Readonly<Record<string, string>>
  }>[] = []
  const ports: TAgentPorts = {
    run: async (request) => {
      const name = request.model.slice('fixture/'.length)
      const attempt = (attempts.get(name) ?? 0) + 1
      attempts.set(name, attempt)
      calls = [...calls, name]
      prompts = [...prompts, request.prompt]
      log = [...log, `${name}#${attempt}:start`]
      const document = options.documents?.[name]
      if (document !== undefined)
        tree = { ...tree, [document]: `${name} v${attempt}` }
      await options.hold?.(name, attempt)
      log = [...log, `${name}#${attempt}:end`]
      return {
        text: JSON.stringify(response(name, attempt)),
        returncode: 0,
        sessionId: 'fixture',
        tokens: 0,
        cost: 0,
        usage: emptyUsage,
        contextTokens: 0,
        contextWindow: 0,
      }
    },
    changed: () => [],
    untracked: () => [],
    render: (path, variables) => {
      renders = [...renders, { path, variables }]
      return path
    },
    savePrompt: (directory, name) => join(directory, name),
    snapshot: () => tree,
    rev: () => '',
    head: () => '',
    history: () => () => [],
    content: () => ({ status: 'ok', data: {} }),
  }
  silenceTerminal()
  return {
    run,
    ports,
    calls: () => calls,
    log: () => log,
    prompts: () => prompts,
    renders: () => renders,
    [Symbol.dispose]: () => {
      run.tracer.close()
      rmSync(dir, { recursive: true, force: true })
      restoreTerminal()
    },
  }
}

const turns = async (count: number): Promise<void> => {
  for (let at = 0; at < count; at += 1)
    await new Promise<void>((resolve) => setImmediate(resolve))
}

const reviewHold = (count = 2) => {
  const entered = new Map<number, Set<string>>()
  return async (name: string, attempt: number): Promise<void> => {
    if (name === 'plan') {
      await turns(5)
      return
    }
    const names = entered.get(attempt) ?? new Set<string>()
    names.add(name)
    entered.set(attempt, names)
    for (let at = 0; at < 50 && names.size < count; at += 1) await turns(1)
  }
}

const reviewNames = ['plan-comprehension', 'plan-readiness'] as const
const concurrentStages: readonly TStage[] = [
  { name: 'plan', strategy: 'serial', activities: ['plan'] },
  { name: 'review-plan', strategy: 'concurrent', activities: [...reviewNames] },
  { name: 'build', strategy: 'serial', activities: ['build'] },
]
const concurrentNames = ['plan', ...reviewNames, 'build']

const contextFor = (run: TRun): TActivityContext => ({
  run,
  prompt: 'implement the request',
  previous: undefined,
  previousStep: undefined,
  upstream: [],
  cohort: [],
  outcomes: [],
  feedback: [],
})

test(
  [
    'given a chain activity sent back by a person',
    'when review segments run with an escalated rejection',
    'it should carry the correction into the named request and return no revise target on approval',
  ].join(', '),
  async () => {
    // given
    using f = fixtureWith(() => work('Finished work'))
    const names = ['build']
    // when
    const result = await runReviewSegments({
      run: f.run,
      names,
      units: unitsFrom(
        asSingleStage(names),
        runnableActivities(names, f.run.cfg, { committing: false }, f.ports),
      ),
      start: contextFor(f.run),
      options: { committing: false },
      fallbackReason: '',
      agentPorts: f.ports,
      rejection: {
        kind: 'escalated',
        activity: 'build',
        text: 'Repair the retry',
        from: 'alice',
        at: 'now',
      },
    })
    // then
    expect(f.prompts()[0]).toContain(
      '## The developer rejected your earlier work',
    )
    expect(f.prompts()[0]).toContain('Repair the retry')
    expect(result).not.toHaveProperty('revises')
  },
)

const execute = (
  fixture: ReturnType<typeof fixtureWith>,
  names: readonly string[],
  params: Readonly<{
    stages?: readonly TStage[]
    ledger?: TAttemptLedger
    onWaiting?: (waiting: TWaiting) => void
  }> = {},
) =>
  runReviewSegments({
    run: fixture.run,
    names,
    units: unitsFrom(
      params.stages ?? asSingleStage(names),
      runnableActivities(
        names,
        fixture.run.cfg,
        { committing: false },
        fixture.ports,
      ),
    ),
    start: contextFor(fixture.run),
    options: { committing: false },
    fallbackReason: 'not accepted',
    agentPorts: fixture.ports,
    ...(params.ledger === undefined ? {} : { ledger: params.ledger }),
    ...(params.onWaiting === undefined ? {} : { onWaiting: params.onWaiting }),
  })

test(
  [
    'given one concurrent review Stage @SC1 @SC4',
    'when readiness rejects once and the writer revises',
    'it should finish the revision before re-asking both reviewers together',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith(
      (name, attempt) => {
        if (name === 'plan') return plan(attempt)
        if (name === 'build') return work('built')
        return verdict(name === 'plan-comprehension' || attempt > 1)
      },
      { hold: reviewHold() },
    )

    // when
    await execute(fixture, concurrentNames, { stages: concurrentStages })

    // then
    const log = fixture.log()
    for (const name of reviewNames) {
      for (const other of reviewNames)
        expect(log.indexOf(`${name}#2:start`)).toBeLessThan(
          log.indexOf(`${other}#2:end`),
        )
      expect(log.indexOf('plan#2:end')).toBeLessThan(
        log.indexOf(`${name}#2:start`),
      )
      expect(fixture.calls().filter((one) => one === name)).toHaveLength(2)
    }
    const rows = fixture.run.tracer.activityRunsFor(fixture.run.runId)
    const revised = rows.find((row) => row.params.name === 'revise-plan')
    const reviews = reviewNames.map(
      (name) => rows.filter((row) => row.params.name === name)[1],
    )
    expect(revised?.ended_at).toBeDefined()
    for (const row of reviews) {
      expect(row?.started_at).toBeDefined()
      expect(row?.ended_at).toBeDefined()
      for (const other of reviews)
        expect(Date.parse(row?.started_at ?? '')).toBeLessThanOrEqual(
          Date.parse(other?.ended_at ?? ''),
        )
      expect(Date.parse(revised?.ended_at ?? '')).toBeLessThanOrEqual(
        Date.parse(row?.started_at ?? ''),
      )
    }
  },
)

for (const { label, stages, members, through, strategy } of [
  {
    label: 'exactly one concurrent Stage',
    stages: concurrentStages,
    members: reviewNames,
    through: 1,
    strategy: 'concurrent' as const,
  },
  {
    label: 'two serial Stages',
    stages: concurrentNames.map((name) => ({
      name,
      strategy: 'serial' as const,
      activities: [name],
    })),
    members: reviewNames,
    through: 2,
    strategy: 'serial' as const,
  },
  {
    label: 'one serial Stage',
    stages: concurrentStages.map((stage) => ({
      ...stage,
      strategy: 'serial' as const,
    })),
    members: reviewNames,
    through: 2,
    strategy: 'serial' as const,
  },
  ...(['serial', 'concurrent'] as const).map((strategy) => ({
    label: `a concurrent Stage followed by a ${strategy} review Stage`,
    stages: [
      ...concurrentStages.slice(0, 2),
      { name: 'review-code', strategy, activities: ['code-review'] },
      ...concurrentStages.slice(2),
    ],
    members: [...reviewNames, 'code-review'],
    through: 2,
    strategy: 'serial' as const,
  })),
  {
    label: 'a boundary missing from the Unit list',
    stages: [],
    members: reviewNames,
    through: -1,
    strategy: 'serial' as const,
  },
]) {
  test(
    [
      `given reviewers from ${label} @SC1 @SC3`,
      'when review boundaries are calculated',
      `it should re-ask with the ${strategy} strategy without moving the boundary`,
    ].join(', '),
    () => {
      // given
      using fixture = fixtureWith(() => verdict(true))
      const names = ['plan', ...members, 'build']
      const activities = runnableActivities(
        names,
        fixture.run.cfg,
        {},
        fixture.ports,
      )

      // when
      const actual = reviewBoundaries(
        unitsFrom(stages, activities),
        names,
        fixture.run.cfg,
      )

      // then
      expect(actual).toEqual([
        { through, group: { at: 1, members }, reAskStrategy: strategy },
      ])
    },
  )
}

test(
  [
    'given concurrent reviewers with separate findings documents @SC7',
    'when readiness rejects once and both reviewers write again together',
    'it should attribute only each reviewer’s own document without an overstep',
  ].join(', '),
  async () => {
    // given
    const documents = {
      'plan-comprehension': 'reviews/plan-comprehension.md',
      'plan-readiness': 'reviews/plan-readiness.md',
    }
    using fixture = fixtureWith(
      (name, attempt) => {
        if (name === 'plan') return plan(attempt)
        if (name === 'build') return work('built')
        return verdict(name === 'plan-comprehension' || attempt > 1)
      },
      {
        hold: reviewHold(),
        documents,
        writes: Object.fromEntries(
          Object.entries(documents).map(([name, path]) => [name, [path]]),
        ),
      },
    )

    // when
    await execute(fixture, concurrentNames, { stages: concurrentStages })

    // then
    for (const name of reviewNames) {
      for (const other of reviewNames)
        expect(fixture.log().indexOf(`${name}#2:start`)).toBeLessThan(
          fixture.log().indexOf(`${other}#2:end`),
        )
      expect(
        observationsIn(fixture.run).findLast((one) => one.activity === name)
          ?.touched,
      ).toEqual([documents[name]])
    }
    expect(
      fixture.run.tracer
        .eventsNamed(fixture.run.runId, WARNING_EVENT)
        .filter((one) => one.kind === 'overstep'),
    ).toEqual([])
  },
)

test(
  [
    'given concurrent reviewers re-asked after a revision @SC8',
    'when readiness leaves a question only a person can answer',
    'it should wait without deciding the group or recording a completed round',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) => {
      if (name === 'plan') return plan(attempt)
      if (name === 'plan-readiness' && attempt === 2)
        return reviewOutputSchema.parse({
          ...verdict(false),
          status: 'fail',
          unresolved: [
            {
              question: 'Which retention window is authorised?',
              consequential: true,
              beyond_this_run: false,
              provisional_answer: '',
            },
          ],
        })
      return verdict(name === 'plan-comprehension')
    })
    let waiting: TWaiting | undefined

    // when
    const actual = await execute(fixture, concurrentNames, {
      stages: concurrentStages,
      onWaiting: (stopped) => {
        waiting = stopped
      },
    })

    // then
    expect(waiting?.reason).toMatchObject({
      kind: 'escalated',
      activity: 'plan-readiness',
    })
    expect(actual.accepted).toBe(false)
    expect(['approved', 'deadlocked', 'exhausted']).not.toContain(
      actual.outcome,
    )
    expect(fixture.calls()).not.toContain('build')
    expect(
      fixture.run.tracer.eventsNamed(fixture.run.runId, 'activities_blocked'),
    ).toEqual([expect.objectContaining({ activities: ['build'] })])
    expect(readLedger(fixture.run, 'revise-plan')).toEqual([])
  },
)

test(
  [
    'given concurrent reviewers that reject two versions @SC2 @SC5',
    'when the writer revises twice before both approve',
    'it should re-ask concurrently each round and carry every latest finding',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith(
      (name, attempt) => {
        if (name === 'plan') return plan(attempt)
        if (name === 'build') return work('built')
        return verdict(attempt > 2, `${name} finding v${attempt}`)
      },
      { hold: reviewHold() },
    )

    // when
    const actual = await execute(fixture, concurrentNames, {
      stages: concurrentStages,
    })

    // then
    expect(actual.accepted).toBe(true)
    for (const attempt of [2, 3])
      for (const name of reviewNames)
        for (const other of reviewNames)
          expect(
            fixture.log().indexOf(`${name}#${attempt}:start`),
          ).toBeLessThan(fixture.log().indexOf(`${other}#${attempt}:end`))
    const writerPrompts = fixture
      .prompts()
      .filter((_, at) => fixture.calls()[at] === 'plan')
    expect(writerPrompts[2]).toContain('plan-comprehension finding v2')
    expect(writerPrompts[2]).toContain('plan-readiness finding v2')
  },
)

test(
  [
    'given reviewers in separate serial Stages @SC3',
    'when readiness rejects once',
    'it should re-ask in declared order with no overlap',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith(
      (name, attempt) => {
        if (name === 'plan') return plan(attempt)
        if (name === 'build') return work('built')
        return verdict(name === 'plan-comprehension' || attempt > 1)
      },
      { hold: reviewHold() },
    )
    const stages: readonly TStage[] = concurrentNames.map((name) => ({
      name,
      strategy: 'serial',
      activities: [name],
    }))

    // when
    await execute(fixture, concurrentNames, { stages })

    // then
    expect(
      fixture
        .log()
        .filter((entry) =>
          reviewNames.some((name) => entry.startsWith(`${name}#2:`)),
        ),
    ).toEqual([
      'plan-comprehension#2:start',
      'plan-comprehension#2:end',
      'plan-readiness#2:start',
      'plan-readiness#2:end',
    ])
    const rows = fixture.run.tracer.activityRunsFor(fixture.run.runId)
    const comprehension = rows.filter(
      (row) => row.params.name === 'plan-comprehension',
    )[1]
    const readiness = rows.filter(
      (row) => row.params.name === 'plan-readiness',
    )[1]
    expect(Date.parse(comprehension?.ended_at ?? '')).toBeLessThanOrEqual(
      Date.parse(readiness?.started_at ?? ''),
    )
  },
)

test(
  [
    'given a concurrent review Stage followed by another reviewer @SC3',
    'when code-review rejects once',
    'it should retain first-pass overlap but re-ask the whole group serially',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith(
      (name, attempt) => {
        if (name === 'plan') return plan(attempt)
        if (name === 'build') return work('built')
        return verdict(name !== 'code-review' || attempt > 1)
      },
      { hold: reviewHold() },
    )
    const members = [...reviewNames, 'code-review']
    const names = ['plan', ...members, 'build']
    const stages: readonly TStage[] = [
      ...concurrentStages.slice(0, 2),
      { name: 'review-code', strategy: 'serial', activities: ['code-review'] },
      ...concurrentStages.slice(2),
    ]

    // when
    await execute(fixture, names, { stages })

    // then
    expect(fixture.log().indexOf('plan-readiness#1:start')).toBeLessThan(
      fixture.log().indexOf('plan-comprehension#1:end'),
    )
    expect(
      fixture
        .log()
        .filter((entry) =>
          members.some((name) => entry.startsWith(`${name}#2:`)),
        ),
    ).toEqual([
      'plan-comprehension#2:start',
      'plan-comprehension#2:end',
      'plan-readiness#2:start',
      'plan-readiness#2:end',
      'code-review#2:start',
      'code-review#2:end',
    ])
  },
)

test(
  [
    'given one concurrent review Stage and a shared attempt ledger @SC5 @SC6',
    'when readiness rejects once and both reviewers then approve',
    'it should build only after approval and charge each participant once per round',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) => {
      if (name === 'plan') return plan(attempt)
      if (name === 'build') return work('built')
      return verdict(name === 'plan-comprehension' || attempt > 1)
    })
    const ledger = attemptLedger()

    // when
    const actual = await execute(fixture, concurrentNames, {
      stages: concurrentStages,
      ledger,
    })

    // then
    expect(actual.accepted).toBe(true)
    expect(fixture.calls().indexOf('build')).toBeGreaterThan(
      fixture.calls().lastIndexOf('plan-readiness'),
    )
    expect(
      fixture.calls().filter((name) => name === 'plan-readiness'),
    ).toHaveLength(2)
    expect(ledger.causes('plan')).toEqual([
      'first attempt',
      'revise round 1 after a review that did not approve',
    ])
    for (const name of reviewNames)
      expect(ledger.causes(name)).toEqual([
        'first attempt',
        'judged again after revise round 1',
      ])
  },
)

test(
  [
    'given concurrent reviewers repeating a disputed finding @SC5',
    'when the writer repeats its dispute without new evidence',
    'it should deadlock without building',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) =>
      name === 'plan' ? plan(attempt, true) : verdict(false),
    )

    // when
    const actual = await execute(fixture, concurrentNames, {
      stages: concurrentStages,
    })

    // then
    expect(actual.outcome).toBe('deadlocked')
    expect(fixture.calls()).not.toContain('build')
  },
)

test(
  [
    'given one concurrent reviewer with no attempts left @SC6',
    'when both reviewers reject the initial plan',
    'it should refuse the whole round before spending another writer attempt',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) =>
      name === 'plan' ? plan(attempt) : verdict(false),
    )
    const ledger = attemptLedger(['plan-readiness', 'plan-readiness'])

    // when
    const actual = await execute(fixture, concurrentNames, {
      stages: concurrentStages,
      ledger,
    })

    // then
    expect(actual.outcome).toBe('exhausted')
    expect(fixture.calls()).toEqual(['plan', ...reviewNames])
    expect(ledger.spent('plan')).toBe(1)
    expect(actual.reason).toContain(
      ledger.refusal('plan-readiness', 3, 'judged again after revise round 1')
        ?.account ?? 'missing refusal',
    )
  },
)

for (const rejectAgain of [false, true]) {
  test(
    [
      'given a plan executed once and revised once @SC3',
      rejectAgain
        ? 'when build returns to plan and the review rejects again'
        : 'when build returns to plan',
      rejectAgain
        ? 'it should refuse a fourth execution with the writer account'
        : 'it should execute a third time with each real cause',
    ].join(', '),
    async () => {
      // given
      using fixture = fixtureWith((name, attempt) => {
        if (name === 'plan') return plan(attempt)
        if (name === 'build')
          return {
            ...work('built'),
            regress_to:
              attempt === 1
                ? { activity: 'plan', because: 'the probe disproved it' }
                : { activity: '', because: '' },
          }
        return verdict(attempt === 2 || (!rejectAgain && attempt > 2))
      })
      const ledger = attemptLedger()
      // when
      const actual = await execute(
        fixture,
        ['plan', 'plan-readiness', 'build'],
        { ledger },
      )
      // then
      expect(ledger.causes('plan')).toEqual([
        'first attempt',
        'revise round 1 after a review that did not approve',
        "sent back by 'build': the probe disproved it",
      ])
      expect(fixture.calls().filter((name) => name === 'plan')).toHaveLength(3)
      if (rejectAgain) {
        expect(actual.outcome).toBe('exhausted')
        expect(actual.reason).toContain(
          ledger.refusal(
            'plan',
            3,
            'revise round 1 after a review that did not approve',
          )?.account ?? 'missing refusal',
        )
        expect(
          fixture.run
            .activityRuns()
            .filter((one) => one.params.name === 'revise-plan'),
        ).toHaveLength(1)
      } else expect(actual.accepted).toBe(true)
    },
  )
}

test(
  [
    'given a writer named in two places @SC3',
    'when the first review rejects once and the second never approves',
    'it should keep one shared execution and revision budget per place',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) => {
      if (name === 'plan') return plan(attempt)
      return verdict(name === 'plan-comprehension' && attempt > 1)
    })
    const ledger = attemptLedger()
    // when
    const actual = await execute(
      fixture,
      ['plan', 'plan-comprehension', 'plan', 'plan-readiness', 'build'],
      { ledger },
    )
    // then
    expect(ledger.causes('plan')).toEqual([
      'first attempt',
      'revise round 1 after a review that did not approve',
    ])
    expect(ledger.causes('plan_2')).toEqual([
      'first attempt',
      'revise round 1 after a review that did not approve',
      'revise round 2 after a review that did not approve',
    ])
    expect(actual.outcome).toBe('exhausted')
    expect(actual.reason).toContain(
      ledger.refusal(
        'plan_2',
        3,
        'revise round 3 after a review that did not approve',
      )?.account ?? 'missing refusal',
    )
    expect(ledger.spent('plan')).toBe(2)
    expect(fixture.calls().filter((name) => name === 'plan')).toHaveLength(5)
  },
)

test(
  [
    'given plan and code review groups in one chain',
    'when each rejects once and then approves',
    'it should settle each before later work, hand build the revised plan, and spend separate budgets',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) => {
      if (name === 'plan') return plan(attempt)
      if (name === 'build' || name === 'test')
        return work(`${name} v${attempt}`)
      return verdict(attempt > 1, `${name} finding`)
    })
    const names = [
      'plan',
      'plan-comprehension',
      'plan-readiness',
      'build',
      'test',
      'code-review',
    ]
    const ledger = attemptLedger()
    const stages: readonly TStage[] = [
      { name: 'discover', strategy: 'serial', activities: ['plan'] },
      {
        name: 'review-plan',
        strategy: 'concurrent',
        activities: ['plan-comprehension', 'plan-readiness'],
      },
      { name: 'deliver', strategy: 'serial', activities: ['build', 'test'] },
      { name: 'accept', strategy: 'serial', activities: ['code-review'] },
    ]

    // when
    const actual = await execute(fixture, names, { stages, ledger })

    // then
    expect(actual.accepted).toBe(true)
    expect(fixture.calls()).toEqual([
      'plan',
      'plan-comprehension',
      'plan-readiness',
      'plan',
      'plan-comprehension',
      'plan-readiness',
      'build',
      'test',
      'code-review',
      'test',
      'code-review',
    ])
    expect(ledger.causes('plan')).toEqual([
      'first attempt',
      'revise round 1 after a review that did not approve',
    ])
    expect(ledger.causes('test')).toEqual([
      'first attempt',
      'revise round 1 after a review that did not approve',
    ])
    expect(ledger.causes('plan-readiness')).toEqual([
      'first attempt',
      'judged again after revise round 1',
    ])
    expect(ledger.causes('code-review')).toEqual([
      'first attempt',
      'judged again after revise round 1',
    ])
    const builtFrom = fixture
      .renders()
      .find((one) => one.path === 'build/user.md')?.variables.previous_envelope
    expect(JSON.parse(builtFrom ?? '{}').summary).toBe('plan v2')
    expect(fixture.prompts()[3]).toContain('plan-comprehension finding')
    expect(fixture.prompts()[3]).toContain('plan-readiness finding')
    expect(readLedger(fixture.run, 'revise-plan')[1]?.changed).toBe(1)
    expect(readLedger(fixture.run)[1]?.changed).toBe(1)
  },
)

test(
  [
    'given a review with no attempt left and a writer with spare attempts @SC3',
    'when the review rejects the initial plan',
    'it should refuse the whole round before revising the writer',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) =>
      name === 'plan' ? plan(attempt) : verdict(false),
    )
    const ledger = attemptLedger(['plan-readiness', 'plan-readiness'])
    // when
    const actual = await execute(fixture, ['plan', 'plan-readiness', 'build'], {
      ledger,
    })
    // then
    expect(actual.outcome).toBe('exhausted')
    expect(actual.revises).toEqual({
      activity: 'plan',
      run: 'revise-plan',
      reviews: ['plan-readiness'],
    })
    expect(fixture.calls()).toEqual(['plan', 'plan-readiness'])
    expect(ledger.spent('plan')).toBe(1)
    expect(actual.reason).toContain(
      ledger.refusal('plan-readiness', 3, 'judged again after revise round 1')
        ?.account ?? 'missing refusal',
    )
  },
)

test(
  [
    'given a plan review that never approves a rewritten plan',
    'when its three writer attempts are spent',
    'it should stop before build and report every reviewer in every round',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) =>
      name === 'plan' ? plan(attempt) : verdict(name === 'plan-comprehension'),
    )
    const ledger = attemptLedger()

    // when
    const actual = await execute(
      fixture,
      ['plan', 'plan-comprehension', 'plan-readiness', 'build'],
      { ledger },
    )

    // then
    expect(actual.outcome).toBe('exhausted')
    expect(actual.accepted).toBe(false)
    expect(ledger.spent('plan')).toBe(3)
    expect(fixture.calls().filter((name) => name === 'plan')).toHaveLength(3)
    expect(fixture.calls()).not.toContain('build')
    const path = join(fixture.run.contextHandoffDir, 'disputes-plan.md')
    expect(actual.reason).toContain(path)
    const report = readFileSync(path, 'utf8')
    expect(report).toContain('## Round 3 reviewers')
    expect(report).toContain('- plan-comprehension: (nothing blocking)')
    expect(report).toContain('- plan-readiness: name the files')
  },
)

test(
  [
    'given the same disputed plan finding and the same evidence on both sides',
    'when the reviewer repeats it after two identical disputes',
    'it should deadlock before build',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) =>
      name === 'plan' ? plan(attempt, true) : verdict(false),
    )
    const ledger = attemptLedger()

    // when
    const actual = await execute(fixture, ['plan', 'plan-readiness', 'build'], {
      ledger,
    })

    // then
    expect(actual.outcome).toBe('deadlocked')
    expect(actual.accepted).toBe(false)
    expect(fixture.calls()).not.toContain('build')
    expect(ledger.spent('plan')).toBe(3)
    expect(actual.reason).toContain('disputes-plan.md')
  },
)

test(
  [
    'given a plan revise that asks a person a question only they can answer',
    'when the plan review segment settles',
    'it should wait before build and record the unreached work as blocked',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) =>
      name === 'plan'
        ? planOutputSchema.parse({
            ...plan(attempt),
            ...(attempt > 1
              ? {
                  status: 'fail',
                  unresolved: [
                    {
                      question: 'Which retention window is authorised?',
                      consequential: true,
                      beyond_this_run: false,
                      provisional_answer: '',
                    },
                  ],
                }
              : {}),
          })
        : verdict(false),
    )
    let waiting: TWaiting | undefined

    // when
    await execute(fixture, ['plan', 'plan-readiness', 'build'], {
      onWaiting: (stopped) => {
        waiting = stopped
      },
    })

    // then
    expect(waiting?.reason.kind).toBe('escalated')
    expect(fixture.calls()).toEqual(['plan', 'plan-readiness', 'plan'])
    expect(
      fixture.run.tracer.eventsNamed(fixture.run.runId, 'activities_blocked'),
    ).toEqual([expect.objectContaining({ activities: ['build'] })])
    expect(
      fixture.run.tracer.eventsNamed(fixture.run.runId, 'activities_cancelled'),
    ).toEqual([])
  },
)

test(
  [
    'given persisted plan rounds beside a different code-review ledger',
    'when a resumed conversation repeats the plan dispute',
    'it should detect the plan repeat without reading or overwriting the code conversation',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) =>
      name === 'plan' ? plan(attempt, true) : verdict(false),
    )
    const previous = roundRecord({
      round: 2,
      reviews: [verdict(false)],
      reviewers: ['plan-readiness'],
      revise: plan(2, true),
    })
    const code = roundRecord({
      round: 8,
      reviews: [verdict(false, 'code finding')],
      revise: undefined,
    })
    writeLedger(fixture.run, [previous], 'revise-plan')
    writeLedger(fixture.run, [code])

    // when
    const actual = await execute(fixture, ['plan', 'plan-readiness', 'build'])

    // then
    expect(actual.outcome).toBe('deadlocked')
    expect(fixture.calls().filter((name) => name === 'plan')).toHaveLength(2)
    expect(readLedger(fixture.run, 'revise-plan')[0]).toEqual(previous)
    expect(
      readLedger(fixture.run, 'revise-plan').map((one) => one.round),
    ).toEqual([2, 3])
    expect(readLedger(fixture.run)).toEqual([code])
  },
)

test(
  [
    'given a revised plan with defaulted empty revision fields',
    'when it neither rewrites a file nor disputes a finding',
    'it should fail the disputesSupported gate without re-asking reviewers or building',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name) =>
      name === 'plan' ? planOutputSchema.parse(CONTEXT) : verdict(false),
    )

    // when, then
    await expect(
      execute(fixture, ['plan', 'plan-readiness', 'build']),
    ).rejects.toThrow('review answered')
    expect(fixture.calls().filter((name) => name === 'plan')).toHaveLength(3)
    expect(
      fixture.calls().filter((name) => name === 'plan-readiness'),
    ).toHaveLength(1)
    expect(fixture.calls()).not.toContain('build')
  },
)

test(
  [
    'given build after an approved plan-review segment',
    'when build requests a regression to plan',
    'it should retain the whole-chain regression scope and rejudge the new plan before rebuilding',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name, attempt) => {
      if (name === 'plan') return plan(attempt)
      if (name === 'build')
        return {
          ...work(`build v${attempt}`),
          regress_to:
            attempt === 1
              ? {
                  activity: 'plan',
                  because: 'the measured boundary requires a different plan',
                }
              : { activity: '', because: '' },
        }
      return verdict(true)
    })

    // when
    const actual = await execute(fixture, ['plan', 'plan-readiness', 'build'])

    // then
    expect(actual.accepted).toBe(true)
    expect(fixture.calls()).toEqual([
      'plan',
      'plan-readiness',
      'build',
      'plan',
      'plan-readiness',
      'build',
    ])
    const builds = fixture
      .renders()
      .filter((one) => one.path === 'build/user.md')
    expect(
      builds.map(
        (one) => JSON.parse(one.variables.previous_envelope ?? '{}').summary,
      ),
    ).toEqual(['plan v1', 'plan v2'])
  },
)

test(
  [
    'given a leading reviewer and a configured builder elsewhere in the registry',
    'when the group has no preceding writer',
    'it should be not-applicable and name the group without falling back to build',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith(() => verdict(false))

    // when
    const actual = await execute(fixture, ['plan-readiness'])

    // then
    expect(actual.outcome).toBe('not-applicable')
    expect(actual.accepted).toBe(false)
    expect(fixture.calls()).toEqual(['plan-readiness'])
    expect(terminalOutput()).toContain(
      'review group [plan-readiness] is not applicable: no preceding writer',
    )
  },
)

test(
  [
    'given a writer whose envelope has no revision fields',
    'when the following group rejects it',
    'it should be not-applicable and name the writer and both missing fields',
  ].join(', '),
  async () => {
    // given
    using fixture = fixtureWith((name) =>
      name === 'brief'
        ? {
            status: 'success',
            summary: '',
            artifacts: [],
            notes_for_next_agent: '',
          }
        : verdict(false),
    )

    // when
    const actual = await execute(fixture, ['brief', 'plan-readiness'])

    // then
    expect(actual.outcome).toBe('not-applicable')
    expect(fixture.calls()).toEqual(['brief', 'plan-readiness'])
    expect(terminalOutput()).toContain(
      "'brief' lacks disputes and changed_files",
    )
    const brief = fixture.run.cfg.activities.find((one) => one.name === 'brief')
    if (brief === undefined) throw new Error('missing fixture writer')
    expect(() => reviseActivity(brief, {}, fixture.ports)).toThrow(
      'no revisable envelope contract',
    )
  },
)

test(
  [
    'given consecutive reviewers in separate Stages',
    'when the folded chain is partitioned at review boundaries',
    'it should end the segment after the last reviewer rather than after the first Stage',
  ].join(', '),
  () => {
    // given
    using fixture = fixtureWith(() => verdict(true))
    const names = ['plan', 'plan-comprehension', 'plan-readiness', 'build']
    const activities = runnableActivities(
      names,
      fixture.run.cfg,
      {},
      fixture.ports,
    )
    const stages: readonly TStage[] = names.map((name) => ({
      name,
      strategy: 'serial',
      activities: [name],
    }))

    // when
    const actual = reviewBoundaries(
      unitsFrom(stages, activities),
      names,
      fixture.run.cfg,
    )

    // then
    expect(actual).toEqual([
      {
        through: 2,
        group: { at: 1, members: ['plan-comprehension', 'plan-readiness'] },
        reAskStrategy: 'serial',
      },
    ])
  },
)
