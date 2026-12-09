import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MIGRATIONS, SCHEMA } from '@polyn/pi-crust-core/trace-schema'
import { activityRunParams, agentConfigSchema } from '../../../../lib/contracts'
import { createTracer } from './trace-db'

const scratch = (): string =>
  mkdtempSync(join(tmpdir(), 'crust-trace-db-test-'))

const tableNames = (dbPath: string): readonly string[] => {
  const db = new Database(dbPath, { readonly: true })
  const rows = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
    )
    .all()
  db.close()
  return rows.map((row) => row.name)
}

/**
 * The columns of one named index, in index order.
 *
 * Order is the assertion, not a detail: a composite index only serves a
 * prefix lookup when the prefix comes first, so `[run_id, type]` and
 * `[type, run_id]` are different decisions with different query plans.
 */
const columnsOfIndex = (dbPath: string, index: string): readonly string[] => {
  const db = new Database(dbPath, { readonly: true })
  const columns = db
    .query<{ name: string | null; seqno: number }, []>(
      `PRAGMA index_info(${index})`,
    )
    .all()
    .toSorted((left, right) => left.seqno - right.seqno)
    .map((column) => column.name)
  db.close()
  return columns.filter((name): name is string => name !== null)
}

/**
 * SQLite's plan for `sql`, one string per step.
 *
 * The steps are asserted on rather than the timings: a test database holds a
 * handful of rows, so every plan is fast and only the plan says which one
 * stays fast at two million events.
 */
const queryPlan = (
  dbPath: string,
  sql: string,
  args: readonly (string | number)[],
): readonly string[] => {
  const db = new Database(dbPath, { readonly: true })
  const steps = db
    .query<{ detail: string }, (string | number)[]>(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...args)
    .map((row) => row.detail)
  db.close()
  return steps
}

/** Every index on `table`, by name. */
const indexNames = (dbPath: string, table: string): readonly string[] => {
  const db = new Database(dbPath, { readonly: true })
  const names = db
    .query<{ name: string }, []>(`PRAGMA index_list(${table})`)
    .all()
    .map((row) => row.name)
  db.close()
  return names
}

/** The shape agentsFor() runs for the sessions list, with one run id per placeholder. */
const AGENTS_FOR_SQL = `SELECT e.run_id, p.owner AS agent, e.payload_json, e.started_at
           FROM events e JOIN activity_runs p ON p.activity_run_id = e.activity_run_id
          WHERE e.run_id IN (?, ?, ?) AND e.type = 'agent_start'
          ORDER BY e.rowid`

/** The shape events() polls with: a run id and a rowid cursor, no type. */
const EVENTS_PAGE_SQL = `SELECT rowid, event_id, run_id, activity_run_id, parent_id, type, name,
                payload_json, tokens, started_at, ended_at
           FROM events
          WHERE run_id = ? AND rowid > ?
          ORDER BY rowid
          LIMIT ?`

/** The shape usage() runs for every session detail. */
const USAGE_SQL =
  "SELECT payload_json FROM events WHERE run_id = ? AND type = 'agent_end'"

test(
  [
    'given data/trace-db::createTracer',
    'when a database is opened for the first time',
    'it should create every table the visualizer reads',
  ].join(', '),
  () => {
    // given
    const dir = scratch()

    // when
    const tracer = createTracer(
      join(dir, 'crust.db'),
      join(dir, 'events.jsonl'),
    )
    tracer.close()

    // then
    expect(tableNames(join(dir, 'crust.db'))).toEqual([
      'activity_runs',
      'agent_sessions',
      'envelopes',
      'events',
      'gate_results',
      'processes',
      'repository_directories',
      'run_directories',
      'sessions',
      'sqlite_sequence',
    ])
  },
)

test(
  [
    'given data/trace-db::createTracer',
    'when the same database is opened a second time',
    'it should migrate idempotently and keep the earlier rows',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const first = createTracer(dbPath, join(dir, 'events.jsonl'))
    first.sessionStart('a1b2c3d4', 'tester', 'quality')
    first.close()

    // when
    const second = createTracer(dbPath, join(dir, 'events.jsonl'))
    second.sessionStart('a1b2c3d4', 'tester', 'follow-up')
    second.close()

    // then
    const db = new Database(dbPath, { readonly: true })
    const row = db
      .query<{ lifecycle: string; status: string }, []>(
        'SELECT lifecycle, status FROM sessions',
      )
      .get()
    db.close()
    expect(row).toEqual({ lifecycle: 'quality + follow-up', status: 'running' })
  },
)

test(
  [
    'given data/trace-db::sessionWorkspace',
    'when a run records the working tree it is executing in',
    'it should keep it on the session, and leave it unknown until it does',
  ].join(', '),
  () => {
    // given — one observer may watch several working trees, so a run that
    // cannot name its own is a run the reader cannot act on. A row written
    // before this existed has to read as unknown, never as the observer's
    // own tree.
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    tracer.sessionStart('a1b2c3d4', 'tester', 'quality')
    tracer.sessionStart('e5f6a7b8', 'tester', 'quality')

    // when — only the first run says where it is
    tracer.sessionWorkspace('a1b2c3d4', '/trees/feature-x', 'andy/feature-x')
    tracer.close()

    // then
    const db = new Database(dbPath, { readonly: true })
    const rows = db
      .query<
        {
          run_id: string
          workspace_root: string | null
          branch: string | null
        },
        []
      >('SELECT run_id, workspace_root, branch FROM sessions ORDER BY run_id')
      .all()
    db.close()
    expect(rows).toEqual([
      {
        run_id: 'a1b2c3d4',
        workspace_root: '/trees/feature-x',
        branch: 'andy/feature-x',
      },
      { run_id: 'e5f6a7b8', workspace_root: null, branch: null },
    ])
  },
)

test(
  [
    'given data/trace-db::sessionWorkspace',
    'when a workspace is nested inside a larger VCS root',
    'it should record vcs_root alongside workspace_root, covering 1.5.2 of specs/todos/FIX-WORKSPACE-AND-VCS-ROOTS.md',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    tracer.sessionStart('a1b2c3d4', 'tester', 'quality')

    // when
    tracer.sessionWorkspace(
      'a1b2c3d4',
      '/trees/feature-x/_newstack',
      'andy/feature-x',
      '/trees/feature-x',
    )
    tracer.close()

    // then
    const db = new Database(dbPath, { readonly: true })
    const row = db
      .query<{ vcs_root: string | null }, [string]>(
        'SELECT vcs_root FROM sessions WHERE run_id = ?',
      )
      .get('a1b2c3d4')
    db.close()
    expect(row?.vcs_root).toEqual('/trees/feature-x')
  },
)

test(
  [
    'given data/trace-db::MIGRATIONS',
    'when a database predates an additive column',
    'it should gain the column on the next open',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const legacy = new Database(dbPath, { create: true })
    legacy.run(
      'CREATE TABLE sessions (run_id TEXT PRIMARY KEY, request TEXT, status TEXT,' +
        ' engineer TEXT, started_at TEXT, ended_at TEXT, total_tokens INTEGER,' +
        ' total_cost REAL)',
    )
    legacy.close()

    // when
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    tracer.close()

    // then
    const db = new Database(dbPath, { readonly: true })
    const columns = db
      .query<{ name: string }, []>('PRAGMA table_info(sessions)')
      .all()
      .map((column) => column.name)
    db.close()
    const expected = MIGRATIONS.filter(([table]) => table === 'sessions').map(
      ([, column]) => column,
    )
    expect(expected.every((column) => columns.includes(column))).toEqual(true)
  },
)

test(
  [
    'given data/trace-db::event',
    'when an event is recorded',
    'it should append the raw JSONL line and insert the queryable row together',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const eventsPath = join(dir, 'events.jsonl')
    const tracer = createTracer(dbPath, eventsPath)

    // when
    const eventId = tracer.event({
      run_id: 'a1b2c3d4',
      activity_run_id: 'a1b2c3d4_01_request',
      type: 'log',
      name: 'request',
      payload: { message: 'hello' },
    })
    tracer.close()

    // then
    const line = JSON.parse(readFileSync(eventsPath, 'utf8').trim())
    expect(line.event_id).toEqual(eventId)
    const db = new Database(dbPath, { readonly: true })
    const row = db
      .query<
        { type: string; payload_json: string; ended_at: string | null },
        []
      >('SELECT type, payload_json, ended_at FROM events')
      .get()
    db.close()
    expect(row).toEqual({
      type: 'log',
      payload_json: '{"message":"hello"}',
      ended_at: null,
    })
  },
)

test(
  [
    'given data/trace-db::sessionStart',
    'when a name is given',
    'it should SET sessions.name, leaving lifecycle on its own column',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))

    // when
    tracer.sessionStart('a1b2c3d4', 'tester', 'quality', 'payments rewrite')
    tracer.close()

    // then
    const db = new Database(dbPath, { readonly: true })
    const row = db
      .query<{ lifecycle: string; name: string | null }, []>(
        'SELECT lifecycle, name FROM sessions',
      )
      .get()
    db.close()
    expect(row).toEqual({ lifecycle: 'quality', name: 'payments rewrite' })
  },
)

test(
  [
    'given data/trace-db::sessionStart',
    'when a second sessionStart carries no name',
    'it should leave the recorded name untouched, so a resume that omits --name does not erase the label',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const first = createTracer(dbPath, join(dir, 'events.jsonl'))
    first.sessionStart('a1b2c3d4', 'tester', 'quality', 'payments rewrite')
    first.close()

    // when — a resume that did not repeat --name
    const second = createTracer(dbPath, join(dir, 'events.jsonl'))
    second.sessionStart('a1b2c3d4', 'tester', 'follow-up')
    second.close()

    // then
    const db = new Database(dbPath, { readonly: true })
    const row = db
      .query<{ name: string | null }, []>('SELECT name FROM sessions')
      .get()
    db.close()
    expect(row).toEqual({ name: 'payments rewrite' })
  },
)

test(
  [
    'given data/trace-db::SCHEMA',
    'when a database is opened',
    'it should index events on run_id then type',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))

    // when
    tracer.close()

    // then — run_id first, so the cursor poll that has no type still uses it
    expect(columnsOfIndex(dbPath, 'idx_events_run_id_type')).toEqual([
      'run_id',
      'type',
    ])
  },
)

test(
  [
    'given packages/visualizer/server/db.ts::agentsFor',
    'when its events+activity_runs lookup runs against an indexed database',
    'it should narrow on type as well as run_id, because the list asks for every run',
  ].join(', '),
  () => {
    // given — the same shape agentsFor() queries on every 500ms poll
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    tracer.sessionStart('a1b2c3d4', 'tester', 'quality')
    const activityRun = {
      activity_run_id: 'a1b2c3d4_01_identify',
      run_id: 'a1b2c3d4',
      seq: 1,
      params: activityRunParams({
        name: 'identify',
        kind: 'agent',
        owner: 'quality',
        description: 'Identify the request',
      }),
      status: 'running' as const,
      error: undefined,
      started_at: '2024-01-01T00:00:00.000Z',
      ended_at: undefined,
    }
    tracer.activityRunUpsert(activityRun)
    tracer.event({
      run_id: 'a1b2c3d4',
      activity_run_id: activityRun.activity_run_id,
      type: 'agent_start',
      name: 'agent_start',
    })
    tracer.close()

    // when
    const plan = queryPlan(dbPath, AGENTS_FOR_SQL, [
      'a1b2c3d4',
      'b2c3d4e5',
      'c3d4e5f6',
    ])

    // then — the index must constrain BOTH columns. An index on run_id alone
    // also removes the SCAN and is still ~3.4s on a real database, because
    // every run id in the database is in the IN list; only type is selective.
    expect(
      plan.some(
        (step) =>
          step.includes('idx_events_run_id_type') &&
          step.includes('run_id=?') &&
          step.includes('type=?'),
      ),
    ).toEqual(true)
    expect(plan.some((step) => /SCAN\s+(e|events)\b/.test(step))).toEqual(false)
  },
)

test(
  [
    'given packages/visualizer/server/db.ts::events',
    'when the trace view polls a run with a rowid cursor and no type',
    'it should still search the index on its run_id prefix',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    tracer.sessionStart('a1b2c3d4', 'tester', 'quality')
    tracer.event({ run_id: 'a1b2c3d4', type: 'log', name: 'request' })
    tracer.close()

    // when
    const plan = queryPlan(dbPath, EVENTS_PAGE_SQL, ['a1b2c3d4', 0, 500])

    // then — this query names no type, so it is the prefix that saves it
    expect(
      plan.some(
        (step) =>
          step.includes('idx_events_run_id_type') && step.includes('run_id=?'),
      ),
    ).toEqual(true)
    expect(plan.some((step) => /SCAN\s+events\b/.test(step))).toEqual(false)
  },
)

test(
  [
    'given packages/visualizer/server/db.ts::usage',
    'when a session detail totals its agent_end payloads',
    'it should search the index rather than scanning events',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    tracer.sessionStart('a1b2c3d4', 'tester', 'quality')
    tracer.event({ run_id: 'a1b2c3d4', type: 'agent_end', name: 'agent_end' })
    tracer.close()

    // when
    const plan = queryPlan(dbPath, USAGE_SQL, ['a1b2c3d4'])

    // then
    expect(
      plan.some(
        (step) =>
          step.includes('idx_events_run_id_type') &&
          step.includes('run_id=?') &&
          step.includes('type=?'),
      ),
    ).toEqual(true)
    expect(plan.some((step) => /SCAN\s+events\b/.test(step))).toEqual(false)
  },
)

test(
  [
    'given packages/visualizer/server/db.ts::agentsFor',
    'when its events+activity_runs lookup runs against an indexed database, covering SC4',
    'it should return exactly the agent_start rows for the requested runs, and none for a run that was not asked for',
  ].join(', '),
  () => {
    // given — one requested run, one unrequested run whose event must not leak in
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    tracer.sessionStart('a1b2c3d4', 'tester', 'quality')
    tracer.sessionStart('deadbeef', 'tester', 'quality')
    const requestedRun = {
      activity_run_id: 'a1b2c3d4_01_identify',
      run_id: 'a1b2c3d4',
      seq: 1,
      params: activityRunParams({
        name: 'identify',
        kind: 'agent',
        owner: 'quality',
        description: 'Identify the request',
      }),
      status: 'running' as const,
      error: undefined,
      started_at: '2024-01-01T00:00:00.000Z',
      ended_at: undefined,
    }
    const otherRun = {
      activity_run_id: 'deadbeef_01_identify',
      run_id: 'deadbeef',
      seq: 1,
      params: activityRunParams({
        name: 'identify',
        kind: 'agent',
        owner: 'builder',
        description: 'Identify the request',
      }),
      status: 'running' as const,
      error: undefined,
      started_at: '2024-01-01T00:00:00.000Z',
      ended_at: undefined,
    }
    tracer.activityRunUpsert(requestedRun)
    tracer.activityRunUpsert(otherRun)
    tracer.event({
      run_id: 'a1b2c3d4',
      activity_run_id: requestedRun.activity_run_id,
      type: 'agent_start',
      name: 'agent_start',
    })
    tracer.event({
      run_id: 'deadbeef',
      activity_run_id: otherRun.activity_run_id,
      type: 'agent_start',
      name: 'agent_start',
    })
    tracer.close()

    // when — the same shape agentsFor() runs, asking only for the first run
    const db = new Database(dbPath, { readonly: true })
    const rows = db
      .query<{ run_id: string; agent: string }, [string]>(
        `SELECT e.run_id, p.owner AS agent
           FROM events e JOIN activity_runs p ON p.activity_run_id = e.activity_run_id
          WHERE e.run_id IN (?) AND e.type = 'agent_start'
          ORDER BY e.rowid`,
      )
      .all('a1b2c3d4')
    db.close()

    // then — indexing the lookup must not change what it finds
    expect(rows).toEqual([{ run_id: 'a1b2c3d4', agent: 'quality' }])
  },
)

test(
  [
    'given data/trace-db::SCHEMA',
    'when a database carries the superseded run_id-only index from an earlier release',
    'it should drop it, and keep the events it indexed',
  ].join(', '),
  () => {
    // given — a database as the previous release left it
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const first = createTracer(dbPath, join(dir, 'events.jsonl'))
    first.sessionStart('a1b2c3d4', 'tester', 'quality')
    first.event({ run_id: 'a1b2c3d4', type: 'log', name: 'request' })
    first.close()
    const seeded = new Database(dbPath)
    seeded.run('CREATE INDEX IF NOT EXISTS idx_events_run_id ON events(run_id)')
    seeded.close()
    expect(indexNames(dbPath, 'events')).toContain('idx_events_run_id')

    // when
    const second = createTracer(dbPath, join(dir, 'events.jsonl'))
    second.close()

    // then — the subset index is gone, the composite remains, the rows are untouched
    expect(indexNames(dbPath, 'events')).not.toContain('idx_events_run_id')
    expect(indexNames(dbPath, 'events')).toContain('idx_events_run_id_type')
    const db = new Database(dbPath, { readonly: true })
    const count = db
      .query<{ total: number }, []>('SELECT COUNT(*) AS total FROM events')
      .get()
    db.close()
    expect(count?.total).toEqual(1)
  },
)

test(
  [
    'given data/trace-db::createTracer',
    'when it reopens a database that already existed and already held events',
    'it should still index events on run_id and type, and keep the rows that were already there',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const first = createTracer(dbPath, join(dir, 'events.jsonl'))
    first.sessionStart('a1b2c3d4', 'tester', 'quality')
    first.event({ run_id: 'a1b2c3d4', type: 'log', name: 'request' })
    first.close()

    // when
    const second = createTracer(dbPath, join(dir, 'events.jsonl'))
    second.close()

    // then
    expect(columnsOfIndex(dbPath, 'idx_events_run_id_type')).toEqual([
      'run_id',
      'type',
    ])
    const db = new Database(dbPath, { readonly: true })
    const count = db
      .query<{ total: number }, []>('SELECT COUNT(*) AS total FROM events')
      .get()
    db.close()
    expect(count?.total).toEqual(1)
  },
)

for (const repository of ['/repos/primary', undefined]) {
  test(
    [
      `given a new session with repository ${repository}`,
      'when its workspace is recorded',
      'it should store the repository or an empty unknown value',
    ].join(', '),
    () => {
      // given
      const dir = scratch()
      const path = join(dir, 'crust.db')
      const tracer = createTracer(path, join(dir, 'events.jsonl'))
      tracer.sessionStart('origin', 'tester', 'test')
      // when
      tracer.sessionWorkspace(
        'origin',
        '/repos/worktree',
        'feature',
        '',
        repository,
      )
      tracer.close()
      // then
      const db = new Database(path, { readonly: true })
      expect(db.query('SELECT repository_root FROM sessions').get()).toEqual({
        repository_root: repository ?? '',
      })
      db.close()
    },
  )
}

test(
  [
    'given an existing trace missing only repository_root',
    'when opened read-only then by a tracer',
    'it should add only that nullable column without rewriting earlier rows or events',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const path = join(dir, 'crust.db')
    const db = new Database(path, { create: true })
    db.run(SCHEMA.replace(/^ {2}repository_root.*\n/m, ''))
    db.run('ALTER TABLE sessions ADD COLUMN vcs_root TEXT')
    db.run(
      "INSERT INTO sessions(run_id, request) VALUES ('a', 'first'), ('b', 'second')",
    )
    db.run(
      "INSERT INTO events(event_id, run_id, type) VALUES ('a-1', 'a', 'log'), ('b-1', 'b', 'log')",
    )
    const columns = db.query('PRAGMA table_info(sessions)').all()
    const rows = db
      .query<Record<string, unknown>, []>(
        'SELECT * FROM sessions ORDER BY run_id',
      )
      .all()
    const events = db.query('SELECT * FROM events ORDER BY event_id').all()
    db.close()
    const reader = new Database(path, { readonly: true })
    expect(reader.query('PRAGMA table_info(sessions)').all()).toEqual(columns)
    reader.close()
    // when
    createTracer(path, join(dir, 'events.jsonl')).close()
    createTracer(path, join(dir, 'events.jsonl')).close()
    // then
    const after = new Database(path, { readonly: true })
    expect(
      after.query('PRAGMA table_info(sessions)').all().slice(0, -1),
    ).toEqual(columns)
    const actual = after
      .query<Record<string, unknown>, []>(
        'SELECT * FROM sessions ORDER BY run_id',
      )
      .all()
    expect(actual.map(({ repository_root, ...row }) => row)).toEqual(rows)
    for (const row of actual) expect(row.repository_root).toBeNull()
    expect(after.query('SELECT * FROM events ORDER BY event_id').all()).toEqual(
      events,
    )
    after.close()
  },
)

test(
  [
    'given the trace persistence API',
    'when a run records its complete lifecycle and agent results',
    'it should preserve events, usage, processes, gates and agent sessions for readers',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    const activity = {
      activity_run_id: 'run_01_build',
      run_id: 'run',
      seq: 1,
      params: activityRunParams({
        name: 'build',
        kind: 'agent',
        owner: 'builder',
        description: 'Build it',
      }),
      status: 'running' as const,
      error: undefined,
      started_at: undefined,
      ended_at: undefined,
    }
    try {
      // when
      tracer.sessionStart('run', 'engineer', 'run', 'named')
      tracer.sessionStart('run', 'engineer', 'run')
      tracer.sessionWorkspace('run', dir, 'topic')
      tracer.sessionRequest('run', 'request')
      tracer.sessionAddUsage('run', 12, 0.25)
      expect(tracer.maxActivityRunSeq('run')).toBe(0)
      tracer.activityRunUpsert(activity)
      expect(tracer.maxActivityRunSeq('run')).toBe(1)
      expect(tracer.activityRunsFor('run')[0]?.params.description).toBe(
        'Build it',
      )
      tracer.event({
        run_id: 'run',
        type: 'log',
        name: 'payload',
        payload: { value: 1 },
      })
      tracer.event({
        run_id: 'run',
        activity_run_id: activity.activity_run_id,
        type: 'log',
        name: 'detail',
        parent_id: 'parent',
        tokens: 3,
        started_at: 'start',
        ended_at: 'end',
      })
      expect(tracer.eventsNamed('run', 'payload')).toEqual([{ value: 1 }])
      tracer.envelopeRow(
        activity,
        'builder',
        'BuildOutput',
        '{"status":"success"}',
        true,
      )
      tracer.envelopeRow(activity, 'builder', 'BuildOutput', '{}', false)
      tracer.gateRow(activity, 'review', {
        checks: [{ item: 'works', ok: true, note: 'verified' }],
      })
      tracer.gateRow(activity, 'review', {
        checks: [{ item: 'works', ok: false, note: 'not yet' }],
      })
      const agent = agentConfigSchema.parse({
        name: 'builder',
        prompts: '.',
        model: 'test/model',
        writes: [],
      })
      tracer.agentSessionRow('run', agent, 'session-one', 10, 100)
      tracer.agentSessionRow('run', agent, 'session-two', 20, 100)
      tracer.processStart('run', 'agent', 'builder', 123, 'fixture')
      tracer.processEnd('run', 123)
      tracer.processStart('run', 'run', '', 124, 'fixture')
      tracer.sessionWaiting('run')
      expect(tracer.activityRunsFor('run')[0]?.status).toBe('fail')
      tracer.sessionStart('run', 'engineer', '')
      tracer.sessionFinish('run', true)
      tracer.sessionFinish('run', false)
      tracer.close()
      const db = new Database(dbPath)
      try {
        // then
        expect(
          db
            .query(
              'SELECT name, request, total_tokens, total_cost, status FROM sessions',
            )
            .get(),
        ).toEqual({
          name: 'named',
          request: 'request',
          total_tokens: 12,
          total_cost: 0.25,
          status: 'fail',
        })
        expect(
          db
            .query('SELECT session_id, context_tokens FROM agent_sessions')
            .get(),
        ).toEqual({ session_id: 'session-two', context_tokens: 20 })
        expect(
          db.query('SELECT passed FROM gate_results ORDER BY id').all(),
        ).toEqual([{ passed: 1 }, { passed: 0 }])
        expect(
          db
            .query('SELECT ended_at FROM processes WHERE ended_at IS NULL')
            .all(),
        ).toEqual([])
      } finally {
        db.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given malformed historical named payloads',
    'when events are read back',
    'it should return only object JSON values',
  ].join(', '),
  () => {
    // given
    const dir = scratch()
    const dbPath = join(dir, 'crust.db')
    const tracer = createTracer(dbPath, join(dir, 'events.jsonl'))
    const writer = new Database(dbPath)
    try {
      for (const payload of [null, 'bad json', '42', '{"kept":true}'])
        writer.run(
          'INSERT INTO events (run_id, name, payload_json) VALUES (?,?,?)',
          ['run', 'history', payload],
        )
      // when
      const actual = tracer.eventsNamed('run', 'history')
      // then
      expect(actual).toEqual([{ kept: true }])
    } finally {
      writer.close()
      tracer.close()
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

for (const legacy of [false, true]) {
  test(
    [
      'given a fresh or earlier trace schema',
      `when opening legacy=${legacy}`,
      'it should provide the additive imported_from column without losing sessions',
    ].join(', '),
    () => {
      // given
      const dir = scratch()
      const path = join(dir, 'crust.db')
      if (legacy) {
        const db = new Database(path)
        db.exec(SCHEMA.replace('  imported_from TEXT,\n', ''))
        db.run('INSERT INTO sessions (run_id) VALUES (?)', ['source'])
        db.close()
      }
      // when
      const tracer = createTracer(path, join(dir, 'events.jsonl'))
      tracer.close()
      const reader = new Database(path)
      try {
        // then
        expect(
          reader
            .query<{ name: string }, []>('PRAGMA table_info(sessions)')
            .all()
            .some((column) => column.name === 'imported_from'),
        ).toBe(true)
        if (legacy)
          expect(reader.query('SELECT run_id FROM sessions').all()).toEqual([
            { run_id: 'source' },
          ])
      } finally {
        reader.close()
        rmSync(dir, { recursive: true, force: true })
      }
    },
  )
}
