import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTracer, resolveWaits } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { processNote } from './process-note'

for (const status of ['success', 'fail', 'stopped', undefined] as const) {
  test(
    [
      `given an end with status ${status}`,
      `when processed`,
      `it should store the optional status`,
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const dbPath = join(f.root, 'crust.db')
      const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
      try {
        tracer.sessionStart('one', 'tester', 'test')
        // when
        processNote({ dbPath, from: 'person', say: () => undefined })({
          runId: 'one',
          runDir: f.root,
          label: 'end',
          note: '',
          status,
        })
        const payload = tracer.eventsNamed('one', 'developer_note').at(-1)
        // then
        if (status === undefined) expect(payload).not.toHaveProperty('status')
        else expect(payload?.status).toBe(status)
      } finally {
        tracer.close()
      }
    },
  )
}

test(
  [
    'given a waiting run',
    'when recording a decision without text through another connection',
    'it should trace it in order without appending steering',
  ].join(', '),
  () => {
    // given
    using f = configurationFixture()
    const dbPath = join(f.root, 'crust.db')
    const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
    tracer.sessionStart('abc', 'tester', 'test')
    tracer.event({
      run_id: 'abc',
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'escalated', activity: 'build' },
    })
    // when
    const actual = processNote({
      dbPath,
      from: 'developer',
      say: () => undefined,
    })({ runId: 'abc', runDir: f.root, note: ' ', label: 'approve' })
    tracer.event({
      run_id: 'abc',
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'acceptance' },
    })
    const waits = resolveWaits(dbPath, 'abc')
    tracer.close()
    // then
    expect(actual).toEqual({ text: '', path: undefined })
    expect(waits[0]?.decisions).toEqual([
      {
        decision: 'approve',
        from: 'developer',
        at: expect.any(String),
        text: '',
      },
    ])
    expect(waits[1]?.decisions).toEqual([])
  },
)

for (const note of ['  ', '  proceed with the fix  '])
  test(
    [
      `given developer note ${JSON.stringify(note)}`,
      'when processed',
      'it should append nonblank text and its trace attribution',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const dbPath = join(f.root, 'crust.db')
      const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
      tracer.sessionStart('abc', 'tester', 'test')
      tracer.close()
      let said: readonly string[] = []
      // when
      const actual = processNote({
        dbPath,
        from: 'developer',
        say: (line) => {
          said = [...said, line]
        },
      })({ runId: 'abc', runDir: f.root, note, label: 'note' })
      // then
      expect(actual.text).toBe(note.trim())
      if (actual.path) {
        expect(readFileSync(actual.path, 'utf8')).toContain(note.trim())
        expect(said[0]).toContain(actual.path)
      } else expect(said).toEqual([])
    },
  )
