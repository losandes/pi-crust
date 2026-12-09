import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PiCrustDb, resolveDbPath } from './db.ts'
import {
  fixtureDbPath,
  insertActivityRun,
  insertEvent,
  insertSession,
} from './trace-db-fixture.test.ts'

for (const mode of ['dead', 'alive', 'unknown', 'legacy'] as const) {
  test(
    [
      `given a ${mode} run process`,
      'when summaries and details are read',
      'it should present liveness while keeping stored session access unchanged',
    ].join(', '),
    () => {
      // given
      using fixture = databaseFixture(fixtureDbPath())
      insertSession(fixture.path, {
        run_id: 'one',
        status: 'running',
        started_at: 'start',
      })
      insertActivityRun(fixture.path, {
        activity_run_id: 'build',
        run_id: 'one',
        status: 'running',
        name: 'build',
      })
      insertEvent(fixture.path, {
        event_id: 'last',
        run_id: 'one',
        started_at: 'last',
      })
      const writer = new Database(fixture.path)
      try {
        if (mode === 'legacy') writer.exec('drop table processes')
        else if (mode !== 'unknown') {
          writer.run(
            "insert into processes (run_id, kind, pid, ended_at) values ('one', 'run', 41, 'closed')",
          )
          writer.run(
            "insert into processes (run_id, kind, pid) values ('one', 'run', 42)",
          )
          writer.run(
            "insert into processes (run_id, kind, pid) values ('one', 'run', NULL)",
          )
          writer.run(
            "insert into processes (run_id, kind, pid) values ('one', 'agent', 43)",
          )
        }
        const db = new PiCrustDb(fixture.path, '', () => mode === 'alive')
        try {
          // when
          const summary = db.sessions()[0]
          const detail = db.sessionDetail('one')
          // then
          expect(summary?.status).toBe(mode === 'dead' ? 'fail' : 'running')
          expect(detail?.session.status).toBe(summary?.status)
          expect(detail?.activityRuns[0]?.status).toBe(
            mode === 'dead' ? 'fail' : 'running',
          )
          expect(summary?.activityRuns[0]?.status).toBe(
            mode === 'dead' ? 'fail' : 'running',
          )
          expect(db.session('one')?.status).toBe('running')
          expect(db.runProcesses([]).size).toBe(0)
          expect(db.lastEventAt('missing')).toBeUndefined()
          expect(db.lastEventAt('one')).toBe('last')
          expect(db.runProcesses(['one']).get('one')).toEqual(
            mode === 'dead' || mode === 'alive'
              ? [
                  { pid: 41, open: false },
                  { pid: 42, open: true },
                ]
              : undefined,
          )
          if (mode === 'dead') expect(summary?.ended_at).toBe('last')
        } finally {
          db.close()
        }
      } finally {
        writer.close()
      }
    },
  )
}

for (const { label, error, type, name, payload, expected } of [
  {
    label: 'failed task gate @SC1 @SC6 @SC7',
    type: 'gate_fail',
    name: 'tasks',
    payload: {},
    expected: ['old'],
  },
  {
    label: 'failed output @SC2',
    error: 'invalid PlanOutput JSON',
    expected: ['old'],
  },
  {
    label: 'errorless failed supersession @SC2',
    type: 'log',
    name: 'attempt_superseded',
    payload: { was: 'fail' },
    expected: ['old'],
  },
  {
    label: 'running supersession @SC7',
    type: 'log',
    name: 'attempt_superseded',
    payload: { was: 'running' },
    expected: [],
  },
  {
    label: 'delivery return @SC7',
    type: 'gate_fail',
    name: 'tasks:deliver',
    payload: {},
    expected: [],
  },
]) {
  test(
    [
      `given ${label}`,
      'when listing recorded sessions',
      'it should embed only replaced failed attempt ids',
    ].join(', '),
    () => {
      // given
      using fixture = databaseFixture(fixtureDbPath())
      for (const run_id of ['r1', 'r2']) {
        insertSession(fixture.path, { run_id })
        insertActivityRun(fixture.path, {
          run_id,
          activity_run_id: run_id === 'r1' ? 'old' : 'other',
          name: 'build',
          status: 'superseded',
          error: run_id === 'r1' ? error : undefined,
          seq: 1,
        })
        insertActivityRun(fixture.path, {
          run_id,
          activity_run_id: `${run_id}-new`,
          name: 'build',
          status: 'success',
          seq: 2,
        })
      }
      if (type)
        insertEvent(fixture.path, {
          event_id: 'event',
          run_id: 'r1',
          activity_run_id: 'old',
          type,
          name,
          payload_json: JSON.stringify(payload),
        })
      const reader = new PiCrustDb(fixture.path)
      try {
        // when
        const actual = reader.sessions()
        // then
        expect(
          actual.find((row) => row.run_id === 'r1')?.failedAttempts,
        ).toEqual(expected)
        expect(
          actual.find((row) => row.run_id === 'r2')?.failedAttempts,
        ).toEqual([])
      } finally {
        reader.close()
      }
    },
  )
}

for (const modern of [true, false]) {
  test(
    [
      `given ${modern ? 'task ends' : 'gate-only task verdicts'} @SC3 @SC6 @SC7`,
      'when listing sessions',
      'it should add one failed task without changing successful builds',
    ].join(', '),
    () => {
      // given
      using fixture = databaseFixture(fixtureDbPath())
      for (const run_id of ['r1', 'r2']) insertSession(fixture.path, { run_id })
      for (const seq of [1, 2])
        insertActivityRun(fixture.path, {
          run_id: 'r1',
          activity_run_id: `build${seq}`,
          name: 'build',
          status: 'success',
          seq,
        })
      if (modern)
        insertEvent(fixture.path, {
          event_id: 'end',
          run_id: 'r1',
          activity_run_id: 'build1',
          type: 'log',
          name: 'task_end',
          started_at: '2026-01-01T00:00:02Z',
          ended_at: '2026-01-01T00:00:03Z',
          payload_json: JSON.stringify({
            task: 'verify-all',
            execution: 'one',
            moment: 'deliver',
            passed: false,
          }),
        })
      insertEvent(fixture.path, {
        event_id: 'verdict',
        run_id: 'r1',
        activity_run_id: 'build1',
        type: 'gate_fail',
        name: 'tasks:deliver',
        started_at: '2026-01-01T00:00:03Z',
        payload_json: JSON.stringify({
          checks: [{ ok: false, item: 'task verify-all' }],
        }),
      })
      if (modern)
        insertEvent(fixture.path, {
          event_id: 'pass',
          run_id: 'r1',
          type: 'log',
          name: 'task_end',
          started_at: '2026-01-01T00:00:05Z',
          ended_at: '2026-01-01T00:00:06Z',
          payload_json: JSON.stringify({
            task: 'verify-all',
            execution: 'two',
            moment: 'deliver',
            passed: true,
          }),
        })
      const reader = new PiCrustDb(fixture.path)
      try {
        // when
        const actual = reader.sessions()
        // then
        const first = actual.find((row) => row.run_id === 'r1')
        expect(first?.failedTasks).toHaveLength(1)
        expect(first?.failedTasks[0]).toMatchObject({
          name: 'verify-all',
          status: 'fail',
          kind: 'code',
          started_at: modern ? '2026-01-01T00:00:02Z' : '2026-01-01T00:00:03Z',
        })
        expect(
          first?.failedTasks[0]?.activity_run_id.startsWith(
            modern ? 'task:' : 'task-verdict:',
          ),
        ).toBe(true)
        expect(first?.activityRuns.map((run) => run.status)).toEqual([
          'success',
          'success',
        ])
        expect(actual.find((row) => row.run_id === 'r2')?.failedTasks).toEqual(
          [],
        )
      } finally {
        reader.close()
      }
    },
  )
}

for (const gateOnly of [true, false]) {
  test(
    [
      `given two sessions with ${gateOnly ? 'a later gate-only verdict' : 'colliding execution ids'} @SC3`,
      'when listing sessions',
      'it should derive tasks independently per session',
    ].join(', '),
    () => {
      // given
      using fixture = databaseFixture(fixtureDbPath())
      for (const run_id of ['r1', 'r2']) {
        insertSession(fixture.path, { run_id })
        const gate = gateOnly && run_id === 'r2'
        insertEvent(fixture.path, {
          event_id: run_id,
          run_id,
          type: gate ? 'gate_fail' : 'log',
          name: gate ? 'tasks:deliver' : 'task_end',
          started_at: '2026-01-01T00:00:02Z',
          ended_at: '2026-01-01T00:00:03Z',
          payload_json: JSON.stringify(
            gate
              ? { checks: [{ ok: false, item: 'task verify-all' }] }
              : { execution: 'same', task: 'verify-all', passed: false },
          ),
        })
      }
      const reader = new PiCrustDb(fixture.path)
      try {
        // when
        const actual = reader.sessions()
        // then
        expect(actual.map((row) => row.failedTasks.length)).toEqual([1, 1])
      } finally {
        reader.close()
      }
    },
  )
}

test(
  [
    'given historical task verdicts with missing identities or malformed payloads @SC6',
    'when listing sessions',
    'it should ignore undrawable task verdicts without losing a failed attempt',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    insertSession(fixture.path, { run_id: 'r1' })
    insertActivityRun(fixture.path, {
      run_id: 'r1',
      activity_run_id: 'old',
      status: 'superseded',
    })
    const writer = new Database(fixture.path)
    try {
      writer.run(
        'INSERT INTO events (run_id, activity_run_id, type, name, payload_json, started_at) VALUES (?, ?, ?, ?, ?, ?)',
        [
          'r1',
          'old',
          'gate_fail',
          'tasks',
          '{"checks":[{"ok":false,"item":"task test"}]}',
          '2026-01-01T00:00:01Z',
        ],
      )
    } finally {
      writer.close()
    }
    const reader = new PiCrustDb(fixture.path)
    try {
      // when
      const actual = reader.sessions()[0]
      // then
      expect(actual?.failedAttempts).toEqual(['old'])
      expect(actual?.failedTasks).toEqual([])
    } finally {
      reader.close()
    }
  },
)

for (const from of ['build', 'tasks:deliver']) {
  test(
    [
      `given historical exhaustion from ${from} and another session @SC1 @SC7 @SC8`,
      'when listing sessions',
      'it should embed only derived blocks and retain persisted counts',
    ].join(', '),
    () => {
      // given
      using fixture = databaseFixture(fixtureDbPath())
      const path = fixture.path
      insertSession(path, { run_id: 'r1' })
      insertSession(path, { run_id: 'r2' })
      for (const [seq, name] of ['plan', 'build'].entries())
        insertActivityRun(path, {
          run_id: 'r1',
          activity_run_id: name,
          name,
          seq,
          kind: 'agent',
          owner: name,
          status: 'success',
          started_at: `2026-01-01T00:00:0${seq}Z`,
        })
      insertEnvelope(path, {
        ...choiceEnvelope('build', 'r1', {
          regress_to: { activity: 'plan', because: 'private report reason' },
        }),
        output_type: 'BuildOutput',
      })
      insertEvent(path, {
        event_id: 'exhausted',
        run_id: 'r1',
        type: 'log',
        name: 'regression_exhausted',
        started_at: '2026-01-01T00:00:03Z',
        payload_json: JSON.stringify({
          from,
          reason:
            "asked to return to 'plan', which has no attempts left in this run: private event reason. Another lap over a stage that has spent its budget is a disagreement no agent is going to settle on its own.",
        }),
      })
      const reader = new PiCrustDb(path)
      try {
        // when
        const actual = reader.sessions()
        // then
        const first = actual.find((row) => row.run_id === 'r1')
        expect(first?.activityRuns).toHaveLength(2)
        expect(first?.activity_run_count).toBe(2)
        expect(first?.exhaustedReturns).toHaveLength(from === 'build' ? 1 : 0)
        if (from === 'build')
          expect(first?.exhaustedReturns[0]).toMatchObject({
            name: 'plan',
            status: 'fail',
          })
        expect(
          actual.find((row) => row.run_id === 'r2')?.exhaustedReturns,
        ).toEqual([])
        expect(JSON.stringify(actual)).not.toContain('private report reason')
        expect(JSON.stringify(actual)).not.toContain('private event reason')
        expect(first?.exhaustedReturns[0]).not.toHaveProperty('because')
      } finally {
        reader.close()
      }
    },
  )
}

test(
  [
    'given an exhaustion event with a NULL event_id @SC8',
    'when listing its session',
    'it should skip the malformed event without failing the session list',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    insertSession(fixture.path, { run_id: 'r1' })
    insertActivityRun(fixture.path, {
      run_id: 'r1',
      activity_run_id: 'build',
      name: 'build',
      started_at: '2026-01-01T00:00:01Z',
    })
    insertEnvelope(fixture.path, {
      ...choiceEnvelope('build', 'r1', {
        regress_to: { activity: 'plan', because: 'needs another plan' },
      }),
      output_type: 'BuildOutput',
    })
    const writer = new Database(fixture.path)
    try {
      writer.run(
        'INSERT INTO events (run_id, type, name, started_at, payload_json) VALUES (?, ?, ?, ?, ?)',
        [
          'r1',
          'log',
          'regression_exhausted',
          '2026-01-01T00:00:03Z',
          JSON.stringify({
            from: 'build',
            attempts: 1,
            spent: ['first attempt'],
          }),
        ],
      )
    } finally {
      writer.close()
    }
    const reader = new PiCrustDb(fixture.path)
    try {
      // when
      const actual = reader.sessions()
      // then
      expect(actual).toHaveLength(1)
      expect(actual[0]?.run_id).toBe('r1')
      expect(actual[0]?.exhaustedReturns).toEqual([])
    } finally {
      reader.close()
    }
  },
)

test(
  [
    'given the session-list query notebook and a disposable fixture schema @SC1 @SC4',
    'when executing its SQL cells',
    'it should select only listed exhaustion events using the documented index',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    for (const [event_id, run_id, name] of [
      ['selected', 'sample-run-1', 'regression_exhausted'],
      ['refused', 'sample-run-1', 'regression_refused'],
      ['other', 'unlisted-run', 'regression_exhausted'],
    ])
      insertEvent(fixture.path, {
        event_id: event_id ?? '',
        run_id: run_id ?? '',
        type: 'log',
        name,
      })
    for (const run_id of ['sample-run-1', 'unlisted-run'])
      for (const name of ['gate', 'attempt_superseded', 'task_end'])
        insertEvent(fixture.path, {
          event_id: `${run_id}-${name}`,
          run_id,
          type: name === 'gate' ? 'gate_fail' : 'log',
          name,
        })
    const notebook = JSON.parse(
      readFileSync(new URL('./db.dbcnb', import.meta.url), 'utf8'),
    ) as { cells: { kind: number; languageId: string; value: string }[] }
    const db = new Database(fixture.path, { readonly: true })
    try {
      // when
      const results = notebook.cells
        .filter((cell) => cell.languageId === 'sql')
        .map((cell) => db.query(cell.value).all())
      // then
      expect(
        notebook.cells.map((cell) => [cell.kind, cell.languageId]),
      ).toEqual([
        [1, 'markdown'],
        [1, 'markdown'],
        [2, 'sql'],
        [2, 'sql'],
        [1, 'markdown'],
        [2, 'sql'],
        [2, 'sql'],
        [1, 'markdown'],
        [2, 'sql'],
        [2, 'sql'],
        [1, 'markdown'],
        [2, 'sql'],
        [2, 'sql'],
      ])
      expect(results[0]).toEqual([
        {
          rowid: 1,
          event_id: 'selected',
          run_id: 'sample-run-1',
          activity_run_id: null,
          parent_id: null,
          type: 'log',
          name: 'regression_exhausted',
          payload_json: null,
          tokens: null,
          started_at: null,
          ended_at: null,
        },
      ])
      for (const index of [2, 4, 6]) {
        expect(results[index]).toHaveLength(1)
        expect(results[index]?.[0]).toMatchObject({
          activity_run_id: null,
          name:
            index === 2
              ? 'gate'
              : index === 4
                ? 'attempt_superseded'
                : 'task_end',
        })
        if (index !== 4)
          expect(results[index]?.[0]).toMatchObject({ run_id: 'sample-run-1' })
        expect(
          results[index + 1]?.some(
            (row) =>
              typeof row === 'object' &&
              row !== null &&
              'detail' in row &&
              String(row.detail).includes('idx_events_run_id_type'),
          ),
        ).toBe(true)
      }
      expect(
        results[1]?.some(
          (row) =>
            typeof row === 'object' &&
            row !== null &&
            'detail' in row &&
            String(row.detail).includes('idx_events_run_id_type'),
        ),
      ).toBe(true)
    } finally {
      db.close()
    }
  },
)

/**
 * Issue #24, 1.1.1: `packages/visualizer/server/db.ts:89` is named explicitly as
 * one of the consumers that MUST resolve its configured path the same way
 * every other consumer does (1.1.2) — expand a leading `~`, expand
 * `{primary_worktree}`, use an absolute value unchanged, otherwise resolve
 * against the repository root.
 *
 * `resolveDbPath` now expands `~` the same way (`db.ts`'s own `expandHome`,
 * duplicated from the shared resolver rather than imported — the server and
 * the factory are separate packages). `{primary_worktree}` is deliberately
 * NOT expanded here: that token exists for a value stated in a repository's
 * own `pi-crust.toml`, not for a flag or environment variable a single
 * developer types at a shell, which is all this function ever sees.
 */

const sealed = (
  overrides: Readonly<Record<string, string | undefined>> = {},
): Readonly<Record<string, string | undefined>> => ({
  CRUST_DB: undefined,
  ...overrides,
})

test(
  [
    'given server/db::resolveDbPath',
    'when CRUST_DB starts with ~',
    "it should expand to the user's home directory, same as every other data-path consumer (1.1.1, 1.1.2)",
  ].join(', '),
  () => {
    // given
    const env = sealed({ CRUST_DB: '~/pi-crust-data/crust.db' })

    // when
    const actual = resolveDbPath(['bun', 'server'], env)

    // then
    expect(actual).toEqual(join(homedir(), 'pi-crust-data', 'crust.db'))
  },
)

test(
  [
    'given server/db::resolveDbPath',
    'when --db is given a ~-prefixed value',
    'it should expand it the same way CRUST_DB does, rather than treating ~ as a literal path segment',
  ].join(', '),
  () => {
    // given
    const env = sealed()

    // when
    const actual = resolveDbPath(
      ['bun', 'server', '--db', '~/pi-crust-data/crust.db'],
      env,
    )

    // then
    expect(actual).toEqual(join(homedir(), 'pi-crust-data', 'crust.db'))
  },
)

test(
  [
    'given server/db::resolveDbPath',
    'when the value is a bare ~ with nothing after it',
    "it should resolve to exactly the home directory, not a literal '~' entry inside cwd",
  ].join(', '),
  () => {
    // given
    const env = sealed({ CRUST_DB: '~' })

    // when
    const actual = resolveDbPath(['bun', 'server'], env)

    // then
    expect(actual).toEqual(homedir())
  },
)

/** Each test owns and disposes its temporary database directory. */
const databaseFixture = (path: string) => ({
  path,
  [Symbol.dispose]: () =>
    rmSync(dirname(path), { recursive: true, force: true }),
})

/** agent_sessions, envelopes and gate_results: raw inserts, each used by one test. */
const insertAgentSession = (
  dbPath: string,
  row: Readonly<{
    run_id: string
    agent: string
    coding_agent?: string | null
    model?: string | null
    session_id?: string | null
    color?: string | null
    context_tokens?: number | null
    context_window?: number | null
    created_at?: string | null
    last_used_at?: string | null
  }>,
): void => {
  const db = new Database(dbPath)
  db.run(
    'INSERT INTO agent_sessions (run_id, agent, coding_agent, model, session_id, color, ' +
      'context_tokens, context_window, created_at, last_used_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [
      row.run_id,
      row.agent,
      row.coding_agent ?? null,
      row.model ?? null,
      row.session_id ?? null,
      row.color ?? null,
      row.context_tokens ?? null,
      row.context_window ?? null,
      row.created_at ?? null,
      row.last_used_at ?? null,
    ],
  )
  db.close()
}

const insertEnvelope = (
  dbPath: string,
  row: Readonly<{
    envelope_id: string
    run_id: string
    activity_run_id?: string | null
    agent?: string | null
    output_type?: string | null
    payload_json?: string | null
    valid?: number | null
    created_at?: string | null
  }>,
): void => {
  const db = new Database(dbPath)
  db.run(
    'INSERT INTO envelopes (envelope_id, run_id, activity_run_id, agent, output_type, ' +
      'payload_json, valid, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [
      row.envelope_id,
      row.run_id,
      row.activity_run_id ?? null,
      row.agent ?? null,
      row.output_type ?? null,
      row.payload_json ?? null,
      row.valid ?? null,
      row.created_at ?? null,
    ],
  )
  db.close()
}

const insertGateResult = (
  dbPath: string,
  row: Readonly<{
    run_id: string
    activity_run_id?: string | null
    gate?: string | null
    passed?: number | null
    violations_json?: string | null
    checks_json?: string | null
    created_at?: string | null
  }>,
): void => {
  const db = new Database(dbPath)
  db.run(
    'INSERT INTO gate_results (run_id, activity_run_id, gate, passed, violations_json, ' +
      'checks_json, created_at) VALUES (?,?,?,?,?,?,?)',
    [
      row.run_id,
      row.activity_run_id ?? null,
      row.gate ?? null,
      row.passed ?? null,
      row.violations_json ?? null,
      row.checks_json ?? null,
      row.created_at ?? null,
    ],
  )
  db.close()
}

const insertAgentEndEvent = (
  dbPath: string,
  runId: string,
  payloadJson: string | null,
): void =>
  insertEvent(dbPath, {
    event_id: `evt_${Math.random()}`,
    run_id: runId,
    type: 'agent_end',
    payload_json: payloadJson,
  })

test(
  [
    'given server/db::PiCrustDb.usage',
    'when an agent_end payload carries input and cache-write tokens',
    'it should count them as read and the output tokens as written (1.2.1)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertAgentEndEvent(
      path,
      'r1',
      JSON.stringify({
        usage: { input_tokens: 10, cache_write_tokens: 5, output_tokens: 7 },
      }),
    )
    const db = new PiCrustDb(path)

    // when
    const actual = db.usage('r1')

    // then
    expect(actual).toEqual({ read: 15, written: 7 })
  },
)

test(
  [
    'given server/db::PiCrustDb.usage',
    "when a payload's JSON does not parse",
    'it should contribute nothing rather than throw (1.2.1)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertAgentEndEvent(path, 'r1', '{not json')
    const db = new PiCrustDb(path)

    // when
    const actual = db.usage('r1')

    // then
    expect(actual).toEqual({ read: 0, written: 0 })
  },
)

test(
  [
    'given server/db::PiCrustDb.usage',
    'when a payload carries no usage key',
    'it should be skipped (1.2.1)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertAgentEndEvent(path, 'r1', JSON.stringify({ model: 'sonnet' }))
    const db = new PiCrustDb(path)

    // when
    const actual = db.usage('r1')

    // then
    expect(actual).toEqual({ read: 0, written: 0 })
  },
)

test(
  [
    'given server/db::PiCrustDb.setArchived',
    'when a session is archived and then restored',
    'it should flip the column both ways and read back each time (1.2.2)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    const db = new PiCrustDb(path)

    // when
    const archived = db.setArchived('r1', true)
    const afterArchive = db.session('r1')
    const restored = db.setArchived('r1', false)
    const afterRestore = db.session('r1')

    // then
    expect(archived).toBe(true)
    expect(afterArchive?.archived).toBe(1)
    expect(restored).toBe(true)
    expect(afterRestore?.archived).toBe(0)
  },
)

test(
  [
    'given server/db::PiCrustDb.setArchived',
    'when the run id does not exist',
    'it should return false (1.2.2)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    const db = new PiCrustDb(path)

    // when
    const actual = db.setArchived('does-not-exist', true)

    // then
    expect(actual).toBe(false)
  },
)

test(
  [
    'given server/db::PiCrustDb.setArchived',
    'when the database predates the archived column',
    'it should throw the stated error (1.2.2)',
  ].join(', '),
  () => {
    // given — a sessions table built without `archived`, as an older tracer left it
    const dir = mkdtempSync(join(tmpdir(), 'crust-no-archived-'))
    using fixture = databaseFixture(join(dir, 'crust.db'))
    const path = fixture.path
    const raw = new Database(path, { create: true })
    raw.run(
      'CREATE TABLE sessions (run_id TEXT PRIMARY KEY, status TEXT, started_at TEXT, ended_at TEXT)',
    )
    raw.run("INSERT INTO sessions (run_id, status) VALUES ('r1', 'success')")
    raw.close()
    const db = new PiCrustDb(path)

    // when

    // then
    expect(() => db.setArchived('r1', true)).toThrow(
      'this db predates the archived column — run any lifecycle once to migrate it',
    )
  },
)

test(
  [
    'given server/db::PiCrustDb',
    'when sessions, activityRuns and agents exist for a run',
    'it should read each back through its own method and through the combined ones (1.2.3)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, {
      run_id: 'r1',
      status: 'success',
      request: 'add a /health endpoint',
      engineer: 'alice',
      archived: 0,
    })
    insertSession(path, { run_id: 'r2', status: 'success', archived: 1 })
    insertActivityRun(path, {
      activity_run_id: 'ar1',
      run_id: 'r1',
      seq: 1,
      name: 'plan',
      kind: 'agent',
      owner: 'architect',
      status: 'success',
    })
    insertAgentSession(path, {
      run_id: 'r1',
      agent: 'architect',
      model: 'sonnet',
      session_id: 'sess-1',
      color: '#a78bfa',
    })
    insertEvent(path, {
      event_id: 'evt1',
      run_id: 'r1',
      activity_run_id: 'ar1',
      type: 'agent_start',
      payload_json: JSON.stringify({
        model: 'opus',
        session_id: 'sess-2',
        color: '#fff',
      }),
      started_at: '2024-01-01T00:00:00Z',
    })
    const db = new PiCrustDb(path, 'my-workspace')

    // when
    const session = db.session('r1')
    const activityRuns = db.activityRuns('r1')
    const agents = db.agentSessions('r1')
    const sessions = db.sessions()
    const sessionDetail = db.sessionDetail('r1')
    const count = db.sessionCount()

    // then
    expect(session?.run_id).toBe('r1')
    expect(session?.workspace).toBe('my-workspace')
    expect(activityRuns).toHaveLength(1)
    expect(activityRuns[0]?.name).toBe('plan')
    // the completed agent_sessions row wins over the started-but-unfinished fallback
    expect(agents).toHaveLength(1)
    expect(agents[0]).toMatchObject({ agent: 'architect', model: 'sonnet' })
    // r2 is archived, so the default (unarchived-only) listing omits it
    expect(sessions.map((s) => s.run_id)).toEqual(['r1'])
    expect(sessions[0]?.activityRuns).toHaveLength(1)
    expect(sessionDetail?.session.run_id).toBe('r1')
    expect(sessionDetail?.activityRuns).toHaveLength(1)
    expect(sessionDetail?.agents).toHaveLength(1)
    expect(count).toBe(2)
  },
)

test(
  [
    'given server/db::PiCrustDb.sessions',
    'when includeArchived is true',
    'it should include archived sessions too (1.2.3)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1', archived: 1 })
    const db = new PiCrustDb(path)

    // when
    const actual = db.sessions(200, true)

    // then
    expect(actual.map((s) => s.run_id)).toEqual(['r1'])
  },
)

test(
  [
    'given server/db::PiCrustDb.agentSessions',
    'when an agent has started but has no agent_sessions row yet',
    "it should fall back to the agent_start event's payload (1.2.3)",
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertActivityRun(path, {
      activity_run_id: 'ar1',
      run_id: 'r1',
      owner: 'builder',
    })
    insertEvent(path, {
      event_id: 'evt1',
      run_id: 'r1',
      activity_run_id: 'ar1',
      type: 'agent_start',
      payload_json: JSON.stringify({
        model: 'opus',
        session_id: 'sess-live',
        color: '#000',
      }),
      started_at: '2024-01-01T00:00:00Z',
    })
    const db = new PiCrustDb(path)

    // when
    const actual = db.agentSessions('r1')

    // then
    expect(actual).toHaveLength(1)
    expect(actual[0]).toMatchObject({
      run_id: 'r1',
      agent: 'builder',
      model: 'opus',
      session_id: 'sess-live',
      color: '#000',
    })
  },
)

test(
  [
    'given server/db::PiCrustDb.agentSessions',
    'when an agent_start event has no owner on its activity_run',
    'it should be skipped (1.2.3)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertActivityRun(path, {
      activity_run_id: 'ar1',
      run_id: 'r1',
      owner: null,
    })
    insertEvent(path, {
      event_id: 'evt1',
      run_id: 'r1',
      activity_run_id: 'ar1',
      type: 'agent_start',
      payload_json: '{not json',
      started_at: '2024-01-01T00:00:00Z',
    })
    const db = new PiCrustDb(path)

    // when
    const actual = db.agentSessions('r1')

    // then
    expect(actual).toHaveLength(0)
  },
)

test(
  [
    'given server/db::PiCrustDb.events',
    'when a page boundary is reached',
    'it should report has_more and a cursor past the last row (1.2.3)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertEvent(path, {
      event_id: 'evt1',
      run_id: 'r1',
      type: 'log',
      name: 'first',
    })
    insertEvent(path, {
      event_id: 'evt2',
      run_id: 'r1',
      type: 'log',
      name: 'second',
    })
    const db = new PiCrustDb(path)

    // when
    const page = db.events('r1', 0, 1)

    // then
    expect(page.events).toHaveLength(1)
    expect(page.events[0]?.name).toBe('first')
    expect(page.has_more).toBe(true)
    expect(page.cursor).toBe(page.events[0]?.rowid)
  },
)

test(
  [
    'given server/db::PiCrustDb.events',
    'when there is no more after the given cursor',
    'it should report has_more false and echo the given cursor back (1.2.3)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    const db = new PiCrustDb(path)

    // when
    const page = db.events('r1', 5)

    // then
    expect(page.events).toHaveLength(0)
    expect(page.has_more).toBe(false)
    expect(page.cursor).toBe(5)
  },
)

test(
  [
    'given server/db::PiCrustDb.envelopes',
    'when an envelope was recorded for a run',
    'it should be read back in creation order (1.2.3)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertEnvelope(path, {
      envelope_id: 'env1',
      run_id: 'r1',
      agent: 'architect',
      output_type: 'TPlan',
      payload_json: '{}',
      valid: 1,
      created_at: '2024-01-01T00:00:00Z',
    })
    const db = new PiCrustDb(path)

    // when
    const actual = db.envelopes('r1')

    // then
    expect(actual).toHaveLength(1)
    expect(actual[0]?.envelope_id).toBe('env1')
  },
)

test(
  [
    'given server/db::PiCrustDb.gates',
    'when a gate result was recorded for a run',
    'it should be read back with its checks (1.2.3)',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertGateResult(path, {
      run_id: 'r1',
      gate: 'default',
      passed: 1,
      violations_json: '[]',
      checks_json: JSON.stringify([{ item: 'tests pass', ok: true, note: '' }]),
      created_at: '2024-01-01T00:00:00Z',
    })
    const db = new PiCrustDb(path)

    // when
    const actual = db.gates('r1')

    // then
    expect(actual).toHaveLength(1)
    expect(actual[0]?.gate).toBe('default')
    expect(actual[0]?.checks_json).toContain('tests pass')
  },
)

test(
  [
    'given server/db::PiCrustDb',
    'when constructed against a path with no database file',
    'it should throw rather than open one that does not exist',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-missing-'))
    using fixture = databaseFixture(join(dir, 'crust.db'))
    const path = fixture.path

    // when

    // then
    expect(() => new PiCrustDb(path)).toThrow(/crust\.db not found/)
  },
)

test(
  [
    'given server/db::PiCrustDb.close',
    'when called after an archive has opened the writer connection',
    'it should close both connections without throwing',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    const db = new PiCrustDb(path)
    db.setArchived('r1', true)

    // when

    // then
    expect(() => db.close()).not.toThrow()
  },
)

test(
  [
    'given a supplied HOME and no database override',
    'when the viewer resolves its store',
    'it should use the machine trace',
  ].join(', '),
  () => {
    // given
    // when
    const actual = resolveDbPath([], { HOME: '/scratch/user' })
    // then
    expect(actual).toBe('/scratch/user/.pi-crust/data/crust.db')
  },
)
for (const recorded of ['absent', 'empty', 'recorded', 'null'] as const) {
  test(
    [
      `given a database with ${recorded} repository origin`,
      'when sessions are read',
      'it should return only recorded origin and never alter the schema',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-db-origin-'))
      const path = join(root, 'crust.db')
      const db = new Database(path, { create: true })
      db.run(
        `CREATE TABLE sessions (run_id TEXT, request TEXT, status TEXT, engineer TEXT, started_at TEXT, ended_at TEXT, total_tokens INTEGER, total_cost REAL${recorded === 'absent' ? '' : ', repository_root TEXT'})`,
      )
      db.run(
        'CREATE TABLE activity_runs (activity_run_id TEXT, run_id TEXT, seq INTEGER, name TEXT, kind TEXT, owner TEXT, description TEXT, status TEXT, error TEXT, started_at TEXT, ended_at TEXT)',
      )
      db.run(
        'CREATE TABLE agent_sessions (run_id TEXT, agent TEXT, coding_agent TEXT, model TEXT, session_id TEXT, created_at TEXT, last_used_at TEXT)',
      )
      db.run(
        'CREATE TABLE events (event_id TEXT, run_id TEXT, activity_run_id TEXT, parent_id TEXT, type TEXT, name TEXT, payload_json TEXT, tokens INTEGER, started_at TEXT, ended_at TEXT)',
      )
      db.run("INSERT INTO sessions(run_id) VALUES ('old')")
      if (recorded === 'recorded' || recorded === 'empty')
        db.run('UPDATE sessions SET repository_root=?', [
          recorded === 'recorded' ? '/repos/alpha' : '',
        ])
      const before = db.query('PRAGMA table_info(sessions)').all()
      db.close()
      const reader = new PiCrustDb(path)
      try {
        // when
        const summaries = reader.sessions()
        const rows = [summaries[0], reader.session('old')]
        expect(summaries[0]?.regressions).toEqual({})
        // then
        for (const row of rows) {
          expect(row?.repository).toBe(
            recorded === 'recorded' ? 'alpha' : undefined,
          )
          expect(row?.repository_root).toBe(
            recorded === 'recorded' ? '/repos/alpha' : undefined,
          )
          if (recorded !== 'recorded')
            expect(Object.hasOwn(row ?? {}, 'repository_root')).toBe(false)
        }
        const check = new Database(path, { readonly: true })
        expect(check.query('PRAGMA table_info(sessions)').all()).toEqual(before)
        check.close()
      } finally {
        reader.close()
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

const choiceEnvelope = (
  id: string,
  runId = 'r1',
  payload: unknown = { approved: false },
) => ({
  envelope_id: `e-${id}`,
  run_id: runId,
  activity_run_id: id,
  agent: 'reviewer',
  output_type: 'ReviewOutput',
  payload_json: JSON.stringify(payload),
  valid: 1,
  created_at: '2026-01-01T00:00:00Z',
})

test(
  [
    'given a rejecting review and a build return',
    'when listing their session',
    'it should embed only the two mark fields',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertActivityRun(path, {
      run_id: 'r1',
      activity_run_id: 'review',
      status: 'success',
    })
    insertActivityRun(path, {
      run_id: 'r1',
      activity_run_id: 'build',
      status: 'success',
    })
    insertEnvelope(
      path,
      choiceEnvelope('review', 'r1', {
        approved: false,
        blocking: ['private findings'],
      }),
    )
    insertEnvelope(path, {
      ...choiceEnvelope('build', 'r1', {
        regress_to: { activity: 'plan', because: 'private reason' },
      }),
      output_type: 'BuildOutput',
    })
    const reader = new PiCrustDb(path)
    try {
      // when
      const actual = reader.sessions()
      // then
      expect(actual[0]?.regressions).toEqual({
        review: { rejected: true, to: '' },
        build: { rejected: false, to: 'plan' },
      })
    } finally {
      reader.close()
    }
  },
)

test(
  [
    'given an approving review and a session without reports',
    'when listing sessions',
    'it should return empty mark records',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertSession(path, { run_id: 'r2' })
    insertActivityRun(path, {
      run_id: 'r1',
      activity_run_id: 'review',
      status: 'success',
    })
    insertEnvelope(path, choiceEnvelope('review', 'r1', { approved: true }))
    const reader = new PiCrustDb(path)
    try {
      // when
      const actual = reader.sessions()
      // then
      expect(actual.map((row) => row.regressions)).toEqual([{}, {}])
    } finally {
      reader.close()
    }
  },
)

test(
  [
    'given two listed runs with rejecting reviews',
    'when listing sessions',
    'it should keep each run choices separate',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    for (const id of ['r1', 'r2']) {
      insertSession(path, { run_id: id })
      insertActivityRun(path, {
        run_id: id,
        activity_run_id: `${id}-review`,
        status: 'success',
      })
      insertEnvelope(path, choiceEnvelope(`${id}-review`, id))
    }
    const reader = new PiCrustDb(path)
    try {
      // when
      const actual = reader.sessions()
      // then
      for (const row of actual)
        expect(row.regressions).toEqual({
          [`${row.run_id}-review`]: { rejected: true, to: '' },
        })
    } finally {
      reader.close()
    }
  },
)

test(
  [
    'given an invalid retry after a valid rejecting review',
    'when listing sessions',
    'it should retain the last valid choice',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertActivityRun(path, {
      run_id: 'r1',
      activity_run_id: 'review',
      status: 'success',
    })
    insertEnvelope(path, choiceEnvelope('review'))
    insertEnvelope(path, {
      ...choiceEnvelope('review', 'r1', { approved: true }),
      envelope_id: 'invalid',
      valid: 0,
      created_at: '2026-01-01T00:00:01Z',
    })
    const reader = new PiCrustDb(path)
    try {
      // when
      const actual = reader.sessions()
      // then
      expect(actual[0]?.regressions).toEqual({
        review: { rejected: true, to: '' },
      })
    } finally {
      reader.close()
    }
  },
)

for (const nextStarted of [true, false]) {
  test(
    [
      `given a rejecting review and ${nextStarted ? 'the next Activity started' : 'the run ended'}`,
      'when reading one session summary',
      'it should hold the latest statuses and review choice together',
    ].join(', '),
    () => {
      // given
      using fixture = databaseFixture(fixtureDbPath())
      const path = fixture.path
      insertSession(path, {
        run_id: 'r1',
        status: nextStarted ? 'running' : 'fail',
        ended_at: nextStarted ? '' : '2026-01-01T00:00:02Z',
      })
      insertActivityRun(path, {
        run_id: 'r1',
        activity_run_id: 'review',
        status: 'success',
        seq: 1,
      })
      insertEnvelope(path, choiceEnvelope('review'))
      if (nextStarted)
        insertActivityRun(path, {
          run_id: 'r1',
          activity_run_id: 'revision',
          name: 'revise-plan',
          status: 'running',
          seq: 2,
        })
      const reader = new PiCrustDb(path)
      try {
        // when
        const actual = reader.sessions()[0]
        // then
        expect(actual?.status).toBe(nextStarted ? 'running' : 'fail')
        expect(
          actual?.activityRuns.find((row) => row.activity_run_id === 'review')
            ?.status,
        ).toBe('success')
        expect(actual?.regressions).toEqual({
          review: { rejected: true, to: '' },
        })
        if (nextStarted)
          expect(actual?.activityRuns.at(-1)?.status).toBe('running')
        else expect(actual?.ended_at).toBe('2026-01-01T00:00:02Z')
      } finally {
        reader.close()
      }
    },
  )
}

test(
  [
    'given recorded envelopes',
    'when listing sessions',
    'it should leave every report byte unchanged',
  ].join(', '),
  () => {
    // given
    using fixture = databaseFixture(fixtureDbPath())
    const path = fixture.path
    insertSession(path, { run_id: 'r1' })
    insertActivityRun(path, {
      run_id: 'r1',
      activity_run_id: 'review',
      status: 'success',
    })
    const inserted = choiceEnvelope('review')
    insertEnvelope(path, inserted)
    const reader = new PiCrustDb(path)
    try {
      // when
      reader.sessions()
      const actual = reader.envelopes('r1')
      // then
      expect(actual).toEqual([inserted])
    } finally {
      reader.close()
    }
  },
)

for (const migrated of [false, true]) {
  test(
    [
      'given stored run import provenance',
      `when reading a database with column=${migrated}`,
      'it should default absent links and list importing runs oldest first',
    ].join(', '),
    () => {
      // given
      using fixture = databaseFixture(fixtureDbPath())
      for (const run_id of ['source', 'destination', 'later'])
        insertSession(fixture.path, { run_id })
      const writer = new Database(fixture.path)
      if (!migrated)
        writer.exec('ALTER TABLE sessions DROP COLUMN imported_from')
      if (migrated) {
        writer.run(
          'UPDATE sessions SET imported_from = ?, started_at = ? WHERE run_id = ?',
          ['source', '2026-01-02', 'later'],
        )
        writer.run(
          'UPDATE sessions SET imported_from = ?, started_at = ? WHERE run_id = ?',
          ['source', '2026-01-01', 'destination'],
        )
      }
      writer.close()
      const reader = new PiCrustDb(fixture.path)
      try {
        // when
        const destination = reader.sessionDetail('destination')
        const source = reader.sessionDetail('source')
        // then
        expect(destination?.imported_from).toBe(migrated ? 'source' : '')
        expect(source?.imported_from).toBe('')
        expect(source?.imported_by).toEqual(
          migrated ? ['destination', 'later'] : [],
        )
      } finally {
        reader.close()
      }
    },
  )
}
