import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SCHEMA } from '@polyn/pi-crust-core/trace-schema'
import { resolveHandoffWrites } from './resolve-handoff-writes'

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), 'crust-handoff-writes-'))
  const path = join(root, 'trace.db')
  const db = new Database(path)
  db.exec(SCHEMA)
  db.run(
    "INSERT INTO activity_runs(activity_run_id, run_id, name, kind, owner) VALUES ('a', 'run', 'first', 'agent', 'first'), ('b', 'run', 'second_2', 'agent', 'second'), ('c', 'run', NULL, NULL, NULL)",
  )
  return { root, path, db }
}

for (const scenario of [
  {
    name: 'created before modified',
    type: 'artifacts',
    payload: '{"created":["a.md",42],"modified":["b.md"],"restored":["c.md"]}',
    written: ['a.md', 'b.md'],
    undone: ['c.md'],
  },
  {
    name: 'restoration alone',
    type: 'artifacts',
    payload: '{"restored":["a.md"]}',
    written: [],
    undone: ['a.md'],
  },
  {
    name: 'consult amendment without its restoration',
    type: 'consult',
    payload: '{"amended":["b.md"],"restored":["a.md"]}',
    written: ['b.md'],
    undone: [],
  },
  {
    name: 'non array keys',
    type: 'artifacts',
    payload: '{"created":"a.md","modified":42,"restored":{}}',
    written: [],
    undone: [],
  },
  ...[
    '{"deleted":["a.md"]}',
    '{"created":[]}',
    '{}',
    '[]',
    'not json',
    'null',
  ].map((payload) => ({
    name: `ignored payload ${payload}`,
    type: 'artifacts',
    payload,
    written: [],
    undone: [],
  })),
]) {
  test(
    [
      `given ${scenario.name}`,
      'when reading handoff writes',
      'it should parse only the recorded string paths',
    ].join(', '),
    () => {
      // given
      const { root, path, db } = fixture()
      db.run(
        'INSERT INTO events(event_id, run_id, activity_run_id, type, payload_json) VALUES (?, ?, ?, ?, ?)',
        ['event', 'run', 'a', scenario.type, scenario.payload],
      )
      db.close()
      try {
        // when
        const actual = resolveHandoffWrites(path)('run')
        // then
        expect(actual).toEqual({
          status: 'ok',
          data:
            scenario.written.length + scenario.undone.length === 0
              ? []
              : [
                  {
                    activityRunId: 'a',
                    run: 'first',
                    kind: 'agent',
                    owner: 'first',
                    written: scenario.written,
                    undone: scenario.undone,
                  },
                ],
        })
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given events on several runs and nullable metadata',
    'when reading one run',
    'it should preserve insertion order and filter unrelated or empty events',
  ].join(', '),
  () => {
    // given
    const { root, path, db } = fixture()
    db.run(`INSERT INTO events(event_id, run_id, activity_run_id, type, payload_json) VALUES
    ('1', 'run', 'b', 'artifacts', '{"created":["second.md"]}'),
    ('2', 'other', 'a', 'artifacts', '{"created":["other.md"]}'),
    ('3', 'run', 'a', 'other', '{"created":["other.md"]}'),
    ('4', 'run', NULL, 'artifacts', '{"created":["other.md"]}'),
    ('5', 'run', 'a', 'artifacts', NULL),
    ('6', 'run', 'a', 'artifacts', '{"modified":["first.md"]}'),
    ('7', 'run', 'c', 'consult', '{"amended":["empty.md"]}')`)
    db.close()
    try {
      // when
      const actual = resolveHandoffWrites(path)('run')
      // then
      expect(actual).toEqual({
        status: 'ok',
        data: [
          {
            activityRunId: 'b',
            run: 'second_2',
            kind: 'agent',
            owner: 'second',
            written: ['second.md'],
            undone: [],
          },
          {
            activityRunId: 'a',
            run: 'first',
            kind: 'agent',
            owner: 'first',
            written: ['first.md'],
            undone: [],
          },
          {
            activityRunId: 'c',
            run: '',
            kind: '',
            owner: '',
            written: ['empty.md'],
            undone: [],
          },
        ],
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

for (const mode of ['missing', 'invalid', 'no-table'] as const) {
  test(
    [
      `given a ${mode} database`,
      'when reading handoff writes',
      'it should settle with an error without changing the file',
    ].join(', '),
    () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'crust-handoff-error-'))
      const path = join(root, 'trace.db')
      if (mode === 'invalid') writeFileSync(path, 'not sqlite')
      if (mode === 'no-table') new Database(path).close()
      const before = existsSync(path) ? readFileSync(path) : undefined
      try {
        // when
        const actual = resolveHandoffWrites(path)('run')
        // then
        expect(actual.status).toBe('error')
        if (before) expect(readFileSync(path)).toEqual(before)
        else expect(existsSync(path)).toBe(false)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
