import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { repoRoot } from '../domains/workspace'
import type {
  TActivityContext,
  TActivityRunHandle,
  TEnvelopeBase,
} from '../lib/contracts'
import { crustConfigSchema } from '../lib/contracts'
import {
  fakeActivity,
  runWithTracer,
  type TAttemptOutcome,
} from './fake-activity'

const envelope: TEnvelopeBase = {
  status: 'success',
  summary: 'prepared result',
  artifacts: [],
  notes_for_next_agent: '',
}

const scratchRun = (resume?: ReadonlySet<string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-fake-activity-'))
  const cfg = crustConfigSchema.parse({
    defaults: { data_dir: join(dir, 'data') },
  })
  const run = runWithTracer(dir, cfg, resume)
  return {
    dir,
    run,
    [Symbol.dispose]: () => {
      run.tracer.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

const anAttempt = (outcomes: readonly TAttemptOutcome[]) => {
  const fixture = scratchRun()
  const activity = fakeActivity('build', outcomes)
  const ctx: TActivityContext = {
    run: fixture.run,
    prompt: '',
    previous: undefined,
    previousStep: undefined,
    upstream: [],
    cohort: [],
    outcomes: [],
    feedback: [],
  }
  const handle: TActivityRunHandle = {
    activityRun: {
      activity_run_id: 'fake0001_01_build',
      run_id: fixture.run.runId,
      seq: 1,
      params: activity.params,
      status: 'running',
      error: undefined,
      started_at: undefined,
      ended_at: undefined,
    },
    log: () => undefined,
  }
  return { ...fixture, activity, ctx, handle }
}

test(
  [
    'given runWithTracer and a scratch directory outside Git',
    'when building a run from the checkout',
    'it should root both paths in scratch and preserve explicit resume credit',
  ].join(', '),
  () => {
    // given
    const checkout = resolve(repoRoot())
    const resume = new Set(['build'])
    using f = scratchRun(resume)

    // when
    const run = f.run

    // then
    expect(run.repoRoot).toBe(f.dir)
    expect(run.vcsRoot).toBe(f.dir)
    expect(checkout.startsWith(run.repoRoot)).toBe(false)
    expect(run.resume).toEqual(resume)
  },
)

for (const { name, outcomes, checks } of [
  {
    name: 'accepted',
    outcomes: [{ kind: 'accepted', envelope }] as const,
    checks: [],
  },
  {
    name: 'violates',
    outcomes: [
      {
        kind: 'violates',
        envelope,
        violations: ['first defect', 'second defect'],
      },
    ] as const,
    checks: [
      { item: 'first defect', ok: false, note: 'first defect' },
      { item: 'second defect', ok: false, note: 'second defect' },
    ],
  },
]) {
  test(
    [
      `given a fakeActivity with an ${name} outcome`,
      'when executing and checking its gate',
      'it should accept the envelope and report exactly its violations',
    ].join(', '),
    async () => {
      // given
      using f = anAttempt(outcomes)

      // when
      const actual = await f.activity.execute(f.ctx, f.handle)
      const report = f.activity.gates[0]?.check(envelope, f.run, [])

      // then
      expect(actual).toEqual({ previous: envelope, accepted: true })
      expect(report).toEqual({ checks })
    },
  )
}

test(
  [
    'given a fakeActivity with a throws outcome',
    'when executing its attempt',
    'it should throw the supplied message',
  ].join(', '),
  () => {
    // given
    using f = anAttempt([{ kind: 'throws', message: 'prepared failure' }])

    // when, then
    expect(() => f.activity.execute(f.ctx, f.handle)).toThrow(
      'prepared failure',
    )
  },
)

test(
  [
    'given a fakeActivity whose script has ended',
    'when executing another attempt',
    'it should repeat the last outcome',
  ].join(', '),
  async () => {
    // given
    using f = anAttempt([{ kind: 'accepted', envelope }])
    await f.activity.execute(f.ctx, f.handle)

    // when
    const actual = await f.activity.execute(f.ctx, f.handle)

    // then
    expect(actual).toEqual({ previous: envelope, accepted: true })
  },
)

test(
  [
    'given a fakeActivity with an empty script',
    'when executing an attempt',
    'it should settle successfully',
  ].join(', '),
  async () => {
    // given
    using f = anAttempt([])

    // when
    const actual = await f.activity.execute(f.ctx, f.handle)

    // then
    expect(actual.accepted).toBe(true)
    expect(actual.previous?.status).toBe('success')
  },
)

for (const kind of ['accepted', 'throws'] as const) {
  test(
    [
      `given a fakeActivity after an ${kind} attempt`,
      'when replaying it',
      'it should return the accepted outcome or a successful fallback after a throw',
    ].join(', '),
    async () => {
      // given
      using f = anAttempt([
        kind === 'accepted'
          ? { kind, envelope }
          : { kind, message: 'prepared failure' },
      ])
      if (kind === 'throws') {
        expect(() => f.activity.execute(f.ctx, f.handle)).toThrow(
          'prepared failure',
        )
      } else {
        await f.activity.execute(f.ctx, f.handle)
      }

      // when
      const actual = await f.activity.replay(f.ctx)

      // then
      expect(actual.accepted).toBe(true)
      expect(actual.previous?.status).toBe('success')
      if (kind === 'accepted') expect(actual.previous).toEqual(envelope)
    },
  )
}

test(
  [
    'given a helper-built run in scratch',
    'when cleanup removes its reported root',
    'it should remove only scratch and leave the checkout and test file intact',
  ].join(', '),
  () => {
    // given
    const checkout = resolve(repoRoot())
    using f = scratchRun()

    // when — this assertion must stop a regression before removal can run
    expect(f.run.repoRoot).toBe(f.dir)
    rmSync(f.run.repoRoot, { recursive: true, force: true })

    // then
    expect(existsSync(f.dir)).toBe(false)
    expect(existsSync(import.meta.path)).toBe(true)
    expect(existsSync(checkout)).toBe(true)
  },
)
