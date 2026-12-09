import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import { z } from 'zod'
import { configurationFixture } from '../../../../testing/definition-fixture.test'
import { resolveWaits } from './resolve-waits'
import { createTracer } from './trace-db'

for (const { label, status, expected } of [
  { label: 'end', status: 'success', expected: 'success' },
  { label: 'end', status: 'fail', expected: 'fail' },
  { label: 'end', status: 'stopped', expected: 'stopped' },
  { label: 'end', status: undefined, expected: undefined },
  { label: 'end', status: 'running', expected: undefined },
  { label: 'approve', status: 'success', expected: undefined },
] as const) {
  test(
    [
      `given ${label} with status ${status}`,
      `when resolving waits`,
      `it should expose ${expected}`,
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const dbPath = join(f.root, 'trace.db')
      const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
      try {
        tracer.sessionStart('one', 'tester', 'test')
        tracer.event({
          run_id: 'one',
          type: 'log',
          name: 'human_gate_open',
          payload: { kind: 'acceptance' },
        })
        tracer.event({
          run_id: 'one',
          type: 'log',
          name: 'developer_note',
          payload: { label, status, from: 'person', at: 'now' },
        })
        // when
        const actual = resolveWaits(dbPath, 'one').at(-1)?.decisions.at(-1)
        // then
        expect(actual?.decision).toBe(label)
        expect(actual?.status).toBe(expected)
      } finally {
        tracer.close()
      }
    },
  )
}

test(
  [
    'given the wait-history notebook and an isolated trace',
    'when its SQL and EXPLAIN cells run read-only',
    'it should return only that run’s events in insertion order and a query plan',
  ].join(', '),
  () => {
    // given
    using f = configurationFixture()
    const dbPath = join(f.root, 'trace.db')
    const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
    const events = [
      { name: 'developer_note', payload: { note: 'before the wait' } },
      {
        name: 'human_gate_open',
        payload: { kind: 'escalated', activity: 'build' },
      },
      {
        name: 'developer_note',
        payload: { label: 'answer', note: 'use 90 days' },
      },
    ]
    try {
      tracer.sessionStart('sample-run', 'tester', 'test')
      for (const event of events)
        tracer.event({ run_id: 'sample-run', type: 'log', ...event })
      tracer.sessionStart('another-run', 'tester', 'test')
      tracer.event({
        run_id: 'another-run',
        type: 'log',
        name: 'human_gate_open',
        payload: { kind: 'plan' },
      })
      const cell = z.object({
        kind: z.number(),
        languageId: z.string(),
        value: z.string(),
      })
      const notebook = z
        .object({ cells: z.tuple([cell, cell, cell]) })
        .parse(
          JSON.parse(
            readFileSync(
              new URL('./resolve-waits.dbcnb', import.meta.url),
              'utf8',
            ),
          ),
        )
      const [prose, query, explain] = notebook.cells
      const db = openDatabase(dbPath, { readonly: true })
      try {
        // when
        const rows = db.query(query.value).all()
        const queryPlan = db.query(explain.value).all()
        // then
        expect(
          notebook.cells.map(({ kind, languageId }) => [kind, languageId]),
        ).toEqual([
          [1, 'markdown'],
          [2, 'sql'],
          [2, 'sql'],
        ])
        expect(prose.value).toContain('idx_events_run_id_type')
        expect(prose.value).toContain(
          'Run only against a database you are authorised to query.',
        )
        expect(rows).toEqual(
          events.map(({ name, payload }) => ({
            name,
            payload_json: JSON.stringify(payload),
          })),
        )
        expect(explain.value).toBe(`explain query plan\n${query.value}`)
        expect(queryPlan.length).toBeGreaterThan(0)
      } finally {
        db.close()
      }
    } finally {
      tracer.close()
    }
  },
)

const revisionTarget = {
  activity: 'build',
  run: 'revise',
  reviews: ['review'],
}
for (const { revises, expected } of [
  { revises: undefined, expected: undefined },
  { revises: revisionTarget, expected: revisionTarget },
  { revises: { activity: '' }, expected: undefined },
])
  test(
    [
      'given an acceptance payload',
      `when resolving target ${JSON.stringify(revises)}`,
      'it should parse a valid revision target independently of the wait',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const dbPath = join(f.root, 'wait.db')
      const tracer = createTracer(dbPath, join(f.root, 'wait.jsonl'))
      try {
        tracer.sessionStart('one', 'tester', 'test')
        tracer.event({
          run_id: 'one',
          type: 'log',
          name: 'human_gate_open',
          payload: { kind: 'acceptance', activity: 'terminal', revises },
        })
        // when
        const actual = resolveWaits(dbPath, 'one').at(-1)
        // then
        expect(actual?.kind).toBe('acceptance')
        expect(actual?.revises).toEqual(expected)
      } finally {
        tracer.close()
      }
    },
  )

const decision = { label: 'approve', from: 'person', at: 'now', note: '' }
test(
  [
    'given ordered waits and notes',
    'when resolving waits',
    'it should attach each decision only to its preceding wait',
  ].join(', '),
  () => {
    // given
    using f = configurationFixture()
    const dbPath = join(f.root, 'trace.db')
    const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
    tracer.sessionStart('one', 'tester', 'test')
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'developer_note',
      payload: decision,
    })
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'escalated', activity: 'build', detail: 'questions' },
    })
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'developer_note',
      payload: { note: 'legacy note' },
    })
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'developer_note',
      payload: decision,
    })
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'acceptance', stage: 'review' },
    })
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'developer_note',
      payload: { ...decision, label: 'answer', note: 'ship it' },
    })
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'developer_note',
      payload: { label: 'note', note: 'standing' },
    })
    tracer.event({
      run_id: 'other',
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'plan' },
    })
    // when
    const actual = resolveWaits(dbPath, 'one')
    tracer.close()
    // then
    expect(actual).toEqual([
      {
        kind: 'escalated',
        activity: 'build',
        detail: 'questions',
        revises: undefined,
        decisions: [
          { decision: 'approve', from: 'person', at: 'now', text: '' },
        ],
      },
      {
        kind: 'acceptance',
        activity: 'review',
        detail: '',
        revises: undefined,
        decisions: [
          { decision: 'answer', from: 'person', at: 'now', text: 'ship it' },
        ],
      },
    ])
  },
)

test(
  [
    'given a missing database',
    'when resolving waits',
    'it should return no waits',
  ].join(', '),
  () => {
    // given
    using f = configurationFixture()
    // when
    const actual = resolveWaits(join(f.root, 'missing.db'), 'one')
    // then
    expect(actual).toEqual([])
  },
)

test(
  [
    'given an empty gate payload',
    'when resolving waits',
    'it should retain a wait with empty fields',
  ].join(', '),
  () => {
    // given
    using f = configurationFixture()
    const dbPath = join(f.root, 'trace.db')
    const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
    tracer.sessionStart('one', 'tester', 'test')
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'human_gate_open',
      payload: {},
    })
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'developer_note',
      payload: decision,
    })
    // when
    const actual = resolveWaits(dbPath, 'one')
    tracer.close()
    // then
    expect(actual[0]).toEqual({
      kind: '',
      activity: '',
      detail: '',
      revises: undefined,
      decisions: [{ decision: 'approve', from: 'person', at: 'now', text: '' }],
    })
  },
)
