import { expect, test } from 'bun:test'

for (const { kind, prefix, count } of [
  { kind: 'escalated', prefix: '', count: 8 },
  { kind: 'plan', prefix: 'none of the chain runs and ', count: 8 },
  { kind: 'acceptance', prefix: 'no pull request is opened and ', count: 8 },
  {
    kind: 'delivery',
    prefix: 'nothing further is pushed, no pull request is opened, and ',
    count: 4,
  },
  { kind: '', prefix: '', count: 2 },
]) {
  test(
    [
      `given a ${kind} wait`,
      `when rendering end instructions`,
      `it should explain the default and chosen status`,
    ].join(', '),
    () => {
      // given
      // when
      const lines = decisionOptions('one', {
        kind,
        activity: 'build',
        revises: undefined,
      })
      // then
      expect(lines).toHaveLength(count)
      expect(lines[lines.indexOf('crust resume one --decision end') + 1]).toBe(
        `    stop — ${prefix}the run ends as stopped; add --status success or --status fail to record that instead`,
      )
    },
  )
}

for (const kind of ['escalated', 'plan', 'acceptance', 'delivery', 'other'])
  for (const revises of [
    undefined,
    { activity: 'build', run: 'revise', reviews: ['review', 'code-review'] },
  ])
    test(
      [
        'given a recorded wait',
        `when rendering options for ${kind} with target ${Boolean(revises)}`,
        'it should explain the applicable reject behavior and text rule',
      ].join(', '),
      () => {
        // given
        // when
        const actual = decisionOptions('one', {
          kind,
          activity: 'build',
          revises,
        }).join('\n')
        // then
        if (kind === 'escalated') {
          expect(actual).toContain('`build` runs again; text is optional')
          expect(actual).toContain('reject ["<text>"]')
        } else if (kind === 'plan')
          expect(actual).toContain(
            '`operator` chooses a chain again using your text',
          )
        else if (kind === 'acceptance')
          expect(actual).toContain(
            revises === undefined
              ? 'reject is unavailable at this wait'
              : '`build` revises its work with your text as review findings, then review, code-review check it again; text is required',
          )
        else expect(actual).not.toContain('--decision reject')
        if (kind === 'acceptance') {
          const page = renderDecisionRequest(
            {
              kind,
              activity: 'deliver',
              detail: 'not accepted',
              ...(revises === undefined ? {} : { revises }),
            },
            'one',
          )
          expect(page).toContain(
            revises === undefined
              ? 'answer keeps going using this context; end stops.'
              : 'reject revises before continuing; end stops.',
          )
        }
      },
    )

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  TEnvelopeBase,
  TRun,
  TTreeWarning,
} from '../../../../lib/contracts'
import { terminalOutput } from '../../../../testing/terminal-capture'
import type { TGateReason } from './human-gate'
import { finishWaiting } from './run-activity-run'

/*
 * The conservative band, spelled out. These cases are about what a GATE does
 * with a consequential question, which is only observable below 50 — above
 * it the dial answers reversible ones before a gate is ever consulted.
 */
const CAUTIOUS = 20

import { EXIT, TRUST_DEFAULT } from '../../../../lib/contracts'
import {
  blockingQuestions,
  decisionOptions,
  gateReason,
  renderDecisionRequest,
  resumeInvocation,
  selfAnswered,
  selfAnsweredIn,
  writeDecisionRequest,
} from './human-gate'
import { gateFixture } from './human-gate-fixture.test'

test(
  [
    'given an escalating Activity',
    'when writing its decision request',
    'it should persist the rendered request in the handoff directory',
  ].join(', '),
  () => {
    // given
    using fixture = gateFixture()
    const reason = {
      kind: 'escalated' as const,
      activity: 'plan',
      questions: ['Which retention window is authorised?'],
    }
    // when
    const path = writeDecisionRequest(
      fixture.run.contextHandoffDir,
      reason,
      fixture.run.runId,
    )
    // then
    expect(path).toBe(
      join(fixture.run.contextHandoffDir, 'decision-request.md'),
    )
    expect(readFileSync(path, 'utf8')).toBe(
      renderDecisionRequest(reason, fixture.run.runId),
    )
    expect(readFileSync(path, 'utf8')).toContain(
      'Which retention window is authorised?',
    )
  },
)

/** A context envelope carrying questions, with sane defaults per question. */
const envelope = (
  unresolved: readonly Readonly<{
    question: string
    consequential: boolean
    beyond_this_run?: boolean
    provisional_answer?: string
  }>[],
): TEnvelopeBase =>
  ({
    status: 'success',
    summary: 'did the thing',
    artifacts: [],
    notes_for_next_agent: '',
    facts: [],
    decisions: [],
    assumptions: [],
    unresolved: unresolved.map((question) => ({
      beyond_this_run: false,
      provisional_answer: '',
      ...question,
    })),
    risks: [],
    objective_met: { met: true, evidence: 'checked' },
    regress_to: { activity: '', because: '' },
  }) as unknown as TEnvelopeBase

test(
  [
    'given use-cases/human-gate::gateReason',
    'when nothing was gated and nothing is consequential',
    'it should let the chain carry on',
  ].join(', '),
  () => {
    // given
    const activity = 'plan'

    // when
    const actual = gateReason({
      activity,
      envelope: envelope([{ question: 'what colour?', consequential: false }]),
      approvedAskers: [],
      hasSuccessor: true,
      trust: CAUTIOUS,
    })

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given use-cases/human-gate::gateReason',
    'when a stage left a consequential question',
    'it should stop even though nobody asked it to',
  ].join(', '),
  () => {
    // given a question a later stage would have to invent the answer to
    const unresolved = [
      { question: 'how long is data retained?', consequential: true },
      { question: 'what should the button say?', consequential: false },
    ]

    // when
    const actual = gateReason({
      activity: 'identify',
      envelope: envelope(unresolved),
      approvedAskers: [],
      hasSuccessor: true,
      trust: CAUTIOUS,
    })

    // then — the Authority Rule: a decision nobody is entitled to make
    expect(actual).toEqual({
      kind: 'escalated',
      activity: 'identify',
      questions: ['how long is data retained?'],
    })
  },
)

test(
  [
    'given use-cases/human-gate::consequentialQuestions',
    'when the envelope is a code activityRun output with no context',
    'it should find nothing rather than fail',
  ].join(', '),
  () => {
    // given
    const verify = {
      status: 'success',
      summary: 'checks ran',
      passed: true,
      failures: [],
    } as unknown as TEnvelopeBase

    // when
    const actual = blockingQuestions(verify, CAUTIOUS)

    // then
    expect(actual).toEqual([])
  },
)

for (const hasSuccessor of [true, false]) {
  test(
    [
      'given a failed envelope with a blocking question',
      `when the asking stage ${hasSuccessor ? 'has a successor' : 'ends the chain'}`,
      'it should escalate because the asking stage itself is unfinished',
    ].join(', '),
    () => {
      // given
      const failed = {
        ...envelope([
          { question: 'Which retention window?', consequential: true },
        ]),
        status: 'fail' as const,
      }

      // when
      const actual = gateReason({
        activity: 'build',
        envelope: failed,
        approvedAskers: [],
        hasSuccessor,
        trust: TRUST_DEFAULT,
      })

      // then
      expect(actual).toEqual({
        kind: 'escalated',
        activity: 'build',
        questions: ['Which retention window?'],
      })
    },
  )
}

test(
  [
    'given a failed envelope with a question at total trust',
    'when gateReason judges the envelope',
    'it should leave failure handling to the agent boundary rather than open a gate',
  ].join(', '),
  () => {
    // given
    const failed = {
      ...envelope([
        { question: 'Which retention window?', consequential: true },
      ]),
      status: 'fail' as const,
    }

    // when
    const actual = gateReason({
      activity: 'build',
      envelope: failed,
      approvedAskers: [],
      hasSuccessor: true,
      trust: 100,
    })

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given use-cases/human-gate::renderDecisionRequest',
    'when a run stops for a consequential question',
    'it should tell the reader nothing is running and how to answer',
  ].join(', '),
  () => {
    // given
    const reason = {
      kind: 'escalated',
      activity: 'identify',
      questions: ['how long is data retained?'],
    } as const

    // when
    const actual = renderDecisionRequest(reason, 'a1b2c3d4')

    // then
    expect(actual).toContain('how long is data retained?')
    expect(actual).toContain('crust resume a1b2c3d4 --decision approve')
    expect(actual).toContain('Nothing is running')
    expect(actual).toContain('crust resume a1b2c3d4 --decision answer')
  },
)

test(
  [
    'given use-cases/human-gate::renderDecisionRequest',
    'when a planner chose a chain and is about to run it',
    'it should list the chain and name the trust level that skips this stop',
  ].join(', '),
  () => {
    // given
    const reason = {
      kind: 'plan',
      activity: 'triage',
      activities: ['design', 'build'],
    } as const

    // when
    const actual = renderDecisionRequest(reason, 'a1b2c3d4')

    // then
    expect(actual).toContain('1. `design`')
    expect(actual).toContain('2. `build`')
    expect(actual).toContain('--trust-level')
  },
)

test(
  [
    'given use-cases/human-gate::gateReason',
    'when the LAST stage leaves a consequential question',
    'it should report it rather than stopping a chain that has already finished',
  ].join(', '),
  () => {
    // given — the Authority Rule protects a LATER stage from inventing an
    // answer, and after the last stage there is no later stage
    const activity = 'code-review'

    // when
    const actual = gateReason({
      activity,
      envelope: envelope([
        { question: 'should retention be 30 or 90 days?', consequential: true },
      ]),
      approvedAskers: [],
      hasSuccessor: false,
      trust: CAUTIOUS,
    })

    // then — otherwise a completed nine-stage run exits `waiting` and offers a
    // resume command with nothing left to resume
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given use-cases/human-gate::resumeInvocation',
    'when a run that was launched with flags stops at a gate',
    'it should repeat those flags in the command that picks it up',
  ].join(', '),
  () => {
    // given — `--trust-level` is a property of the INVOCATION and is stored
    // nowhere, so a developer who resumes without it loses the gate they asked
    // for and finds out by the chain sailing past it
    const argv = [
      'bun',
      '/runtime/cli.ts',
      'run',
      'specs/stats.md',
      '--trust-level',
      '30',
    ]

    // when
    const actual = resumeInvocation(argv, '9afffac5')

    // then
    expect(actual).toBe(
      'crust run specs/stats.md --trust-level 30 ' +
        '--run-id 9afffac5 --resume',
    )
  },
)

test(
  [
    'given use-cases/human-gate::resumeInvocation',
    'when the run was already a resumed one',
    'it should not stack a second --run-id or a second --resume onto the line',
  ].join(', '),
  () => {
    // given — the second gate of a run that was already picked up once
    const argv = [
      'bun',
      '/runtime/cli.ts',
      'run',
      'specs/stats.md',
      '--run-id',
      '9afffac5',
      '--resume',
    ]

    // when
    const actual = resumeInvocation(argv, '9afffac5')

    // then
    expect(actual).toBe('crust run specs/stats.md --run-id 9afffac5 --resume')
  },
)

test(
  [
    'given use-cases/human-gate::resumeInvocation',
    'when the prompt was given inline rather than as a path',
    'it should quote it, because this line exists to be pasted',
  ].join(', '),
  () => {
    // given — one argv entry full of spaces; unquoted it becomes six arguments
    // and the command fails in a way that looks like crust's fault
    const argv = [
      'bun',
      '/runtime/cli.ts',
      'triage',
      'name the top-level directories. change nothing.',
    ]

    // when
    const actual = resumeInvocation(argv, 'ac3127d9')

    // then
    expect(actual).toBe(
      'crust triage "name the top-level directories. change ' +
        'nothing." --run-id ac3127d9 --resume',
    )
  },
)

test(
  [
    'given use-cases/human-gate::resumeInvocation',
    'when an argument already contains a quote',
    'it should escape it rather than ending the string early',
  ].join(', '),
  () => {
    // given
    const argv = ['bun', '/runtime/cli.ts', 'run', 'add a "health" endpoint']

    // when
    const actual = resumeInvocation(argv, 'a1')

    // then
    expect(actual).toContain('"add a \\"health\\" endpoint"')
  },
)

test(
  [
    'given use-cases/human-gate::gateReason',
    'when trust is raised and the question is reversible',
    'it should let the run carry on rather than stopping for it',
  ].join(', '),
  () => {
    // given — a cache window is a constant, and a wrong guess costs a line
    const reversible = envelope([
      {
        question: 'cache for 60s or 300s?',
        consequential: true,
        beyond_this_run: false,
        provisional_answer: '60s, matching the neighbouring endpoint',
      },
    ])

    // when
    const actual = gateReason({
      activity: 'design',
      envelope: reversible,
      approvedAskers: [],
      hasSuccessor: true,
      trust: 50,
    })

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given use-cases/human-gate::gateReason',
    'when trust is raised but acting would reach beyond this run',
    'it should still stop, even though the stage knows what it would do',
  ].join(', '),
  () => {
    // given — the test is this run's blast radius, not the importance of
    // the subject. Choosing a canonical column in a document is not beyond
    // this run; running the migration that adopts it is.
    const beyond = envelope([
      {
        question: 'shall I run the migration that adopts the uuid column?',
        consequential: true,
        beyond_this_run: true,
        provisional_answer: 'run it against the primary',
      },
    ])

    // when
    const actual = gateReason({
      activity: 'design',
      envelope: beyond,
      approvedAskers: [],
      hasSuccessor: true,
      trust: 90,
    })

    // then — a schema decided wrongly is paid for by everyone downstream
    expect(actual?.kind).toBe('escalated')
  },
)

test(
  [
    'given use-cases/human-gate::gateReason',
    'when trust is total',
    'it should not stop even for a question it could not answer',
  ].join(', '),
  () => {
    // given — 100 means "decide it yourself and do not come back", which is
    // the whole point. An unanswered question here is a defect in the
    // report, not a reason to halt.
    const unanswerable = envelope([
      { question: 'which column?', consequential: true, beyond_this_run: true },
    ])

    // when
    const actual = gateReason({
      activity: 'design',
      envelope: unanswerable,
      approvedAskers: [],
      hasSuccessor: true,
      trust: 100,
    })

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given use-cases/human-gate::selfAnswered',
    'when a stage answered its own question under a raised dial',
    'it should report the question AND the answer it chose',
  ].join(', '),
  () => {
    // given — the bargain of a raised dial is seeing what it bought
    const decided = envelope([
      {
        question: 'how long is the retention window?',
        consequential: true,
        beyond_this_run: false,
        provisional_answer: '90 days, matching the sibling service',
      },
    ])

    // when
    const actual = selfAnswered(decided, 60)

    // then
    expect(actual).toEqual([
      {
        question: 'how long is the retention window?',
        answer: '90 days, matching the sibling service',
      },
    ])
  },
)

test(
  [
    'given use-cases/human-gate::selfAnswered',
    'when a stage proceeded with no answer at all',
    'it should say that, rather than reporting an empty string as an answer',
  ].join(', '),
  () => {
    // given — "I carried on without deciding" is the worst case and must be
    // the most visible, not the blankest
    const decided = envelope([
      {
        question: 'which region?',
        consequential: true,
        beyond_this_run: false,
      },
    ])

    // when
    const actual = selfAnswered(decided, 100)

    // then
    expect(actual[0]?.answer).toContain('no answer offered')
  },
)

test(
  [
    'given use-cases/human-gate::gateReason',
    'when the dial is at its default and a consequential question has an answer',
    'it should not stop, which is the complaint this change exists to fix',
  ].join(', '),
  () => {
    // given — every question of this shape stopped a medium run before, and
    // a chain of nine stages stopped at nearly every one of them. A
    // colleague would pick one, say so, and be corrected later.
    const decided = envelope([
      {
        question: 'which temporal model — span-tagged or interval?',
        consequential: true,
        beyond_this_run: false,
        provisional_answer:
          'interval, because the reconciliation query reads ranges',
      },
    ])

    // when
    const actual = gateReason({
      activity: 'design',
      envelope: decided,
      approvedAskers: [],
      hasSuccessor: true,
      trust: TRUST_DEFAULT,
    })

    // then
    expect(actual).toBeUndefined()
  },
)

const runWithEvents = (
  events: readonly Readonly<Record<string, unknown>>[],
): TRun =>
  ({
    runId: 'a1b2c3d4',
    tracer: {
      eventsNamed: (_runId: string, _name: string) => events,
    },
  }) as unknown as TRun

test(
  [
    'given use-cases/human-gate::selfAnsweredIn',
    'when the run answered its own questions and trust permits reporting them',
    'it should read them back from the trace',
  ].join(', '),
  () => {
    // given
    const run = runWithEvents([
      { activity: 'design', question: 'which store?', answer: 'postgres' },
    ])

    // when
    const actual = selfAnsweredIn(run, 70)

    // then
    expect(actual).toEqual([
      { activity: 'design', question: 'which store?', answer: 'postgres' },
    ])
  },
)

test(
  [
    'given use-cases/human-gate::selfAnsweredIn',
    'when trust is below the provisional floor',
    'it should report nothing, since a low-trust run cannot answer for itself',
  ].join(', '),
  () => {
    // given
    const run = runWithEvents([
      { activity: 'design', question: 'which store?', answer: 'postgres' },
    ])

    // when
    const actual = selfAnsweredIn(run, 10)

    // then
    expect(actual).toEqual([])
  },
)

test(
  [
    'given use-cases/human-gate::selfAnsweredIn',
    'when an event carries no question',
    'it should skip it rather than report a blank one',
  ].join(', '),
  () => {
    // given
    const run = runWithEvents([{ activity: 'design', answer: 'postgres' }])

    // when
    const actual = selfAnsweredIn(run, 70)

    // then
    expect(actual).toEqual([])
  },
)

test(
  [
    'given use-cases/human-gate::decisionOptions',
    'when a gate stops a run',
    'it should name every way out, and the resume line at the end',
  ].join(', '),
  () => {
    // given
    const runId = 'a1b2c3d4'

    // when
    const actual = decisionOptions(runId, {
      kind: 'escalated',
      activity: 'build',
      revises: undefined,
    })

    // then
    expect(actual.join('\n')).toContain(
      `crust resume ${runId} --decision answer`,
    )
    expect(actual.join('\n')).toContain(`crust resume ${runId} --decision end`)
    expect(actual.join('\n')).toContain(
      `crust resume ${runId} --decision approve`,
    )
    expect(actual).toHaveLength(8)
  },
)

for (const cause of ['uncommitted', 'forge'] as const) {
  test(
    [
      `given delivery waiting for the operator because of ${cause}`,
      'when its decision request and waiting instructions are rendered',
      'it should describe the blocker and resume without offering answer, approve or reject',
    ].join(', '),
    () => {
      // given
      using fixture = gateFixture()
      const { run } = fixture
      const warnings: readonly TTreeWarning[] = ['build', 'test'].map(
        (activity) => ({
          kind: 'uncommitted',
          activities: [activity],
          activityRunIds: [`id_${activity}`],
          stage: 'implement',
          paths: [`${activity}.ts`],
          note: `${activity}: signing prompt unanswered`,
        }),
      )
      const reason: TGateReason = {
        kind: 'delivery',
        activity: 'gh-pull-request',
        cause,
        outstanding: cause === 'uncommitted' ? warnings : [],
        refusal:
          cause === 'forge' ? 'git push failed: SSH agent unavailable' : '',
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
        payload: { kind: 'delivery', cause, request },
      })

      // when
      const actual = renderDecisionRequest(reason, run.runId)
      const exit = finishWaiting(run, request)
      const output = terminalOutput()

      // then
      expect(exit).toBe(EXIT.WAITING)
      expect(actual).toContain('## Why')
      expect(actual).toContain('## What happens next')
      expect(actual).toContain('No answer is needed')
      expect(actual).toContain('1Password')
      expect(actual).toContain('your own signing configuration')
      expect(actual).toContain(`crust resume ${run.runId}`)
      expect(actual).toContain('--decision end')
      if (cause === 'uncommitted') {
        expect(actual).toContain(
          'Nothing has been pushed and no pull request is open',
        )
        expect(actual).toContain(
          '- build: 1 path(s) — build: signing prompt unanswered',
        )
        expect(actual).toContain(
          '- test: 1 path(s) — test: signing prompt unanswered',
        )
      } else {
        expect(actual).toContain(reason.refusal)
        expect(actual).toContain('Nothing reached the forge')
      }
      expect(output).toContain(request)
      expect(output).toContain(`crust resume ${run.runId}`)
    },
  )
}
