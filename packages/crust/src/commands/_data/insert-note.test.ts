import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { insertNote } from './insert-note'

for (const status of ['success', 'fail', 'stopped', undefined] as const) {
  test(
    [
      `given an end with status ${status}`,
      `when inserted`,
      `it should preserve the optional status`,
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const dbPath = join(f.root, 'crust.db')
      const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
      try {
        tracer.sessionStart('one', 'tester', 'test')
        // when
        insertNote({ dbPath })({
          runId: 'one',
          label: 'end',
          note: '',
          from: 'person',
          at: 'now',
          filePath: '',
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
    'given a disposable trace',
    'when a developer note is inserted',
    'it should preserve text attribution time and recorded path',
  ].join(', '),
  () => {
    // given
    using f = configurationFixture()
    const dbPath = join(f.root, 'crust.db')
    const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
    tracer.sessionStart('abc', 'tester', 'test')
    tracer.close()
    // when
    insertNote({ dbPath })({
      runId: 'abc',
      label: 'note',
      note: 'proceed',
      at: '2026-01-01T00:00:00.000Z',
      filePath: '/note.md',
      from: 'developer',
    })
    // then
    const reader = createTracer(dbPath, join(f.root, 'events.jsonl'))
    expect(reader.eventsNamed('abc', 'developer_note')).toEqual([
      {
        label: 'note',
        note: 'proceed',
        from: 'developer',
        at: '2026-01-01T00:00:00.000Z',
        recorded: '/note.md',
      },
    ])
    reader.close()
  },
)
