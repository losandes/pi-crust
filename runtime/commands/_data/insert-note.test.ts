import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { insertNote } from './insert-note'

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
