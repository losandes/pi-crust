import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  TActivityRun,
  TActivityRunStatus,
  TTracer,
} from '../../../../lib/contracts'
import { activityRunParams } from '../../../../lib/contracts'
import { appendSteering, readSteering } from '../../../agents'
import { activityRunsToCarry, writeHandoffPointer } from '../../../handoff'
import { createTracer, readRunState } from '../../../trace'
import { seedBranch } from './branch-seed'

const scratch = (): string => mkdtempSync(join(tmpdir(), 'crust-branch-seed-'))

const activityRunRecord = (
  runId: string,
  seq: number,
  name: string,
  status: TActivityRunStatus,
): TActivityRun => ({
  activity_run_id: `${runId}_${String(seq).padStart(2, '0')}_${name}`,
  run_id: runId,
  seq,
  params: activityRunParams({
    name,
    kind: 'agent',
    owner: name,
    description: `Do the ${name} work`,
  }),
  status,
  error: undefined,
  started_at: '2024-01-01T00:00:00.000Z',
  ended_at: '2024-01-01T00:00:01.000Z',
})

/** A source run with four activities, the last two reachable by `activityRunsToCarry`. */
const buildSourceRun = (
  dataDir: string,
  runId: string,
  planOwner = 'plan',
): Readonly<{
  dbPath: string
  carry: readonly string[]
  sessionDir: string
}> => {
  const dbPath = join(dataDir, 'crust.db')
  const tracer: TTracer = createTracer(
    dbPath,
    join(dataDir, 'sessions', runId, 'events.jsonl'),
  )
  tracer.sessionStart(runId, 'tester', 'sdlc')
  tracer.sessionWorkspace(runId, '/repo', 'main')
  const activities: ReadonlyArray<
    readonly [number, string, TActivityRunStatus]
  > = [
    [1, 'scout', 'success'],
    [2, 'conceptualize', 'success'],
    [3, 'design', 'success'],
    [4, 'plan', 'success'],
  ]
  for (const [seq, name, status] of activities) {
    const record = activityRunRecord(runId, seq, name, status)
    tracer.activityRunUpsert({
      ...record,
      params: { ...record.params, owner: name === 'plan' ? planOwner : name },
    })
    tracer.event({
      run_id: runId,
      activity_run_id: record.activity_run_id,
      type: 'narration',
      name: `${name} text`,
      payload: { turn: 1, channel: 'text', text: `thinking about ${name}` },
    })
    tracer.envelopeRow(
      record,
      name,
      'TEnvelope',
      JSON.stringify({ summary: name }),
      true,
    )
    tracer.gateRow(record, 'plan-gate', { checks: [], notes: '' } as never)
  }
  tracer.agentSessionRow(
    runId,
    {
      name: 'scout',
      coding_agent: 'claude',
      model: 'opus',
      color: 'blue',
    } as never,
    'sess_1',
    100,
    200,
  )
  tracer.close()

  const sessionDir = join(dataDir, 'sessions', runId)
  mkdirSync(join(sessionDir, 'scout', 'pi_sessions'), { recursive: true })
  writeFileSync(
    join(sessionDir, 'scout', 'envelope.json'),
    '{"summary":"scout"}\n',
  )
  writeFileSync(join(sessionDir, 'scout', 'pi_sessions', 'sess_1.json'), '{}\n')
  writeFileSync(
    join(sessionDir, 'agent_map.json'),
    '{"scout":{"session_id":"sess_1"}}\n',
  )
  writeFileSync(join(sessionDir, 'events.jsonl'), 'should not be carried\n')
  writeFileSync(join(sessionDir, 'resume.log'), 'should not be carried\n')
  writeFileSync(
    join(sessionDir, 'invocation.json'),
    `${JSON.stringify({
      command: 'run',
      argv: ['--handoff', '/somewhere/else', '--run-id', runId],
      cwd: '/repo',
    })}\n`,
  )

  const handoffDir = join(sessionDir, 'context_handoff')
  mkdirSync(handoffDir, { recursive: true })
  writeHandoffPointer(sessionDir, handoffDir)
  writeFileSync(join(handoffDir, 'scout.md'), '# scout output\n')
  appendSteering(handoffDir, 'an earlier instruction\n')

  const state = readRunState(dbPath, runId)
  const carry =
    state === undefined
      ? []
      : activityRunsToCarry(state.activityRuns, 'design').map(
          (activityRun) => activityRun.activity_run_id,
        )
  return { dbPath, carry, sessionDir }
}

test(
  [
    'given data/branch-seed::seedBranch',
    'when a branch is seeded for an activity in the middle of the chain',
    'it should carry exactly the standing activities before it, skippable on resume',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const { dbPath, carry } = buildSourceRun(dataDir, 'src00001')

    // when
    seedBranch({
      dbPath,
      sourceSessionDir: join(dataDir, 'sessions', 'src00001'),
      branchSessionDir: join(dataDir, 'sessions', 'brn00001'),
      sourceRunId: 'src00001',
      branchRunId: 'brn00001',
      carry,
      seeding: 'fork',
      at: '2026-01-01T00:00:00.000Z',
    })

    // then — the branch reads as having completed exactly the carried names
    const state = readRunState(dbPath, 'brn00001')
    expect(state?.completed.toSorted()).toEqual(
      ['scout', 'conceptualize'].toSorted(),
    )
    expect(state?.resumable).toBe(true)
  },
)

test(
  [
    'given data/branch-seed::seedBranch',
    'when a branch is seeded',
    'it should leave the source run byte-for-byte untouched',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const { dbPath, carry, sessionDir } = buildSourceRun(dataDir, 'src00002')
    const before = readRunState(dbPath, 'src00002')
    const steeringBefore = readSteering(join(sessionDir, 'context_handoff'))

    // when
    seedBranch({
      dbPath,
      sourceSessionDir: join(dataDir, 'sessions', 'src00002'),
      branchSessionDir: join(dataDir, 'sessions', 'brn00002'),
      sourceRunId: 'src00002',
      branchRunId: 'brn00002',
      carry,
      seeding: 'fork',
      at: '2026-01-01T00:00:00.000Z',
    })

    // then
    const after = readRunState(dbPath, 'src00002')
    expect(after?.activityRuns.map((a) => a.status)).toEqual(
      before?.activityRuns.map((a) => a.status),
    )
    expect(readSteering(join(sessionDir, 'context_handoff'))).toBe(
      steeringBefore,
    )
  },
)

test(
  [
    'given data/branch-seed::seedBranch',
    'when events belong to a carried activity run',
    'it should copy them under the branch run id, with different event ids',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const { dbPath, carry } = buildSourceRun(dataDir, 'src00003')

    // when
    seedBranch({
      dbPath,
      sourceSessionDir: join(dataDir, 'sessions', 'src00003'),
      branchSessionDir: join(dataDir, 'sessions', 'brn00003'),
      sourceRunId: 'src00003',
      branchRunId: 'brn00003',
      carry,
      seeding: 'fork',
      at: '2026-01-01T00:00:00.000Z',
    })

    // then
    const db = new Database(dbPath, { readonly: true })
    const sourceEvents = db
      .query<{ event_id: string }, [string]>(
        'SELECT event_id FROM events WHERE run_id=?',
      )
      .all('src00003')
    const branchEvents = db
      .query<{ event_id: string }, [string]>(
        'SELECT event_id FROM events WHERE run_id=?',
      )
      .all('brn00003')
    db.close()
    expect(sourceEvents.length).toBeGreaterThan(0)
    expect(branchEvents.length).toBe(2) // scout + conceptualize narration events
    const sourceIds = new Set(sourceEvents.map((e) => e.event_id))
    for (const row of branchEvents) {
      expect(sourceIds.has(row.event_id)).toBe(false)
    }
  },
)

test(
  [
    'given data/branch-seed::seedBranch',
    'when seeding is "fork"',
    'it should carry agent_map.json and pi_sessions/, and envelope.json either way',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const { dbPath, carry } = buildSourceRun(dataDir, 'src00004')

    // when
    const seeded = seedBranch({
      dbPath,
      sourceSessionDir: join(dataDir, 'sessions', 'src00004'),
      branchSessionDir: join(dataDir, 'sessions', 'brn00004'),
      sourceRunId: 'src00004',
      branchRunId: 'brn00004',
      carry,
      seeding: 'fork',
      at: '2026-01-01T00:00:00.000Z',
    })

    // then
    expect(existsSync(join(seeded.sessionDir, 'agent_map.json'))).toBe(true)
    expect(
      existsSync(
        join(seeded.sessionDir, 'scout', 'pi_sessions', 'sess_1.json'),
      ),
    ).toBe(true)
    expect(existsSync(join(seeded.sessionDir, 'scout', 'envelope.json'))).toBe(
      true,
    )
  },
)

test(
  [
    'given data/branch-seed::seedBranch',
    'when seeding is "fresh"',
    'it should drop agent_map.json and pi_sessions/, but keep envelope.json',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const { dbPath, carry } = buildSourceRun(dataDir, 'src00005')

    // when
    const seeded = seedBranch({
      dbPath,
      sourceSessionDir: join(dataDir, 'sessions', 'src00005'),
      branchSessionDir: join(dataDir, 'sessions', 'brn00005'),
      sourceRunId: 'src00005',
      branchRunId: 'brn00005',
      carry,
      seeding: 'fresh',
      at: '2026-01-01T00:00:00.000Z',
    })

    // then
    expect(existsSync(join(seeded.sessionDir, 'agent_map.json'))).toBe(false)
    expect(existsSync(join(seeded.sessionDir, 'scout', 'pi_sessions'))).toBe(
      false,
    )
    expect(existsSync(join(seeded.sessionDir, 'scout', 'envelope.json'))).toBe(
      true,
    )
  },
)

test(
  [
    'given data/branch-seed::seedBranch',
    'when the branch is seeded',
    'it should rewrite invocation.json to drop --handoff and its value',
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const { dbPath, carry } = buildSourceRun(dataDir, 'src00006')

    // when
    const seeded = seedBranch({
      dbPath,
      sourceSessionDir: join(dataDir, 'sessions', 'src00006'),
      branchSessionDir: join(dataDir, 'sessions', 'brn00006'),
      sourceRunId: 'src00006',
      branchRunId: 'brn00006',
      carry,
      seeding: 'fork',
      at: '2026-01-01T00:00:00.000Z',
    })

    // then
    const invocation = JSON.parse(
      readFileSync(join(seeded.sessionDir, 'invocation.json'), 'utf8'),
    ) as { argv: readonly string[]; cwd: string }
    expect(invocation.argv).not.toContain('--handoff')
    expect(invocation.argv).not.toContain('/somewhere/else')
    expect(invocation.cwd).toBe('/repo')
  },
)

test(
  [
    'given data/branch-seed::seedBranch',
    'when the branch is seeded',
    "it should start the branch's sessions row with zero tokens and cost",
  ].join(', '),
  () => {
    // given
    const dataDir = scratch()
    const { dbPath, carry } = buildSourceRun(dataDir, 'src00007')
    const db = new Database(dbPath)
    db.run(
      'UPDATE sessions SET total_tokens=12345, total_cost=6.78 WHERE run_id=?',
      ['src00007'],
    )
    db.close()

    // when
    seedBranch({
      dbPath,
      sourceSessionDir: join(dataDir, 'sessions', 'src00007'),
      branchSessionDir: join(dataDir, 'sessions', 'brn00007'),
      sourceRunId: 'src00007',
      branchRunId: 'brn00007',
      carry,
      seeding: 'fork',
      at: '2026-01-01T00:00:00.000Z',
    })

    // then
    const readback = new Database(dbPath, { readonly: true })
    const row = readback
      .query<{ total_tokens: number; total_cost: number }, [string]>(
        'SELECT total_tokens, total_cost FROM sessions WHERE run_id=?',
      )
      .get('brn00007')
    readback.close()
    expect(row).toEqual({ total_tokens: 0, total_cost: 0 })
  },
)

for (const mode of ['success', 'transaction', 'copy', 'cleanup'] as const) {
  test(
    [
      'given an existing destination run with files',
      `when an into seed encounters ${mode}`,
      'it should preserve existing bytes and own its copy cleanup',
    ].join(', '),
    () => {
      // given
      const dir = scratch()
      const { dbPath, sessionDir, carry } = buildSourceRun(
        dir,
        'source00',
        'architect',
      )
      const destination = join(dir, 'sessions', 'dest0000')
      const handoffDir = join(destination, 'custom-handoff')
      mkdirSync(join(destination, 'scout'), { recursive: true })
      mkdirSync(join(handoffDir, 'nested'), { recursive: true })
      writeFileSync(
        join(destination, 'scout/envelope.json'),
        'destination envelope',
      )
      writeFileSync(
        join(destination, 'invocation.json'),
        'destination invocation',
      )
      writeFileSync(join(handoffDir, 'scout.md'), 'destination handoff')
      writeFileSync(join(sessionDir, 'extra.json'), 'session bytes')
      mkdirSync(join(sessionDir, 'context_handoff/nested'))
      writeFileSync(
        join(sessionDir, 'context_handoff/nested/build.md'),
        'build bytes',
      )
      const tracer = createTracer(dbPath, join(destination, 'events.jsonl'))
      tracer.sessionStart('dest0000', 'tester', 'ship')
      tracer.event({
        run_id: 'source00',
        activity_run_id: 'source00_04_plan',
        type: 'artifacts',
        name: 'plan artifacts',
        payload: { created: ['nested/build.md'] },
      })
      tracer.event({
        run_id: 'source00',
        activity_run_id: 'source00_04_plan',
        type: 'artifacts',
        name: 'architect artifacts',
        payload: { created: ['nested/build.md'] },
      })
      tracer.close()
      const before = readRunState(dbPath, 'source00')
      if (mode === 'copy') chmodSync(join(handoffDir, 'nested'), 0o555)
      let sequence = 10

      // when
      const invoke = () =>
        seedBranch({
          dbPath,
          sourceSessionDir: sessionDir,
          branchSessionDir: destination,
          sourceRunId: 'source00',
          branchRunId: 'dest0000',
          carry,
          seeding: 'fresh',
          at: '2026-01-01T00:00:00.000Z',
          into: {
            handoffDir,
            ownerActivityRunId: 'import-owner',
            nextSeq: () => {
              if (mode === 'cleanup') chmodSync(handoffDir, 0o555)
              if (mode === 'transaction' || mode === 'cleanup')
                throw new Error('sequence failed')
              const value = sequence
              sequence += 1
              return value
            },
          },
        })

      // then
      try {
        if (mode === 'success') {
          const result = invoke()
          expect(result.copied.toSorted()).toEqual(
            [
              join(destination, 'extra.json'),
              join(handoffDir, 'nested/build.md'),
              join(handoffDir, 'steering.md'),
            ].toSorted(),
          )
          expect(
            readFileSync(join(handoffDir, 'nested/build.md'), 'utf8'),
          ).toBe('build bytes')
          expect(readFileSync(join(handoffDir, 'steering.md'), 'utf8')).toBe(
            readFileSync(
              join(sessionDir, 'context_handoff/steering.md'),
              'utf8',
            ),
          )
          expect(
            readRunState(dbPath, 'dest0000')?.activityRuns.map(
              (row) => row.seq,
            ),
          ).toEqual([10, 11])
          const db = new Database(dbPath, { readonly: true })
          expect(
            db
              .query('SELECT imported_from FROM sessions WHERE run_id = ?')
              .get('dest0000'),
          ).toEqual({ imported_from: 'source00' })
          expect(
            db
              .query(
                'SELECT name, payload_json FROM events WHERE run_id = ? AND type = ?',
              )
              .all('dest0000', 'artifacts'),
          ).toEqual(
            ['plan artifacts', 'architect artifacts'].map((name) => ({
              name,
              payload_json: JSON.stringify({
                created: ['nested/build.md'],
                observed: false,
                imported_from: 'source00',
              }),
            })),
          )
          db.close()
        } else {
          expect(invoke).toThrow(
            mode === 'cleanup'
              ? `could not remove ${join(handoffDir, 'steering.md')}`
              : mode === 'transaction'
                ? 'sequence failed; removed 3 file(s) this seed had copied'
                : 'could not seed run dest0000 from source00:',
          )
          expect(readRunState(dbPath, 'dest0000')?.activityRuns).toEqual([])
          const db = new Database(dbPath, { readonly: true })
          expect(
            db
              .query('SELECT imported_from FROM sessions WHERE run_id = ?')
              .get('dest0000'),
          ).toEqual({ imported_from: null })
          db.close()
          expect(existsSync(join(destination, 'extra.json'))).toBe(false)
          if (mode !== 'cleanup') {
            expect(readdirSync(handoffDir).toSorted()).toEqual([
              'nested',
              'scout.md',
            ])
            expect(readdirSync(join(handoffDir, 'nested'))).toEqual([])
          }
        }
        expect(
          readFileSync(join(destination, 'scout/envelope.json'), 'utf8'),
        ).toBe('destination envelope')
        expect(readFileSync(join(destination, 'invocation.json'), 'utf8')).toBe(
          'destination invocation',
        )
        expect(readFileSync(join(handoffDir, 'scout.md'), 'utf8')).toBe(
          'destination handoff',
        )
        expect(readRunState(dbPath, 'source00')).toEqual(before)
      } finally {
        chmodSync(handoffDir, 0o755)
        chmodSync(join(handoffDir, 'nested'), 0o755)
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}
