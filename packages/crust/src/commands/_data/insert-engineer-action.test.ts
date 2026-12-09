import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { insertEngineerAction } from './insert-engineer-action'

test(
  [
    'given a disposable trace',
    'when a message action is inserted twice at the same instant',
    'it should preserve both independent events and their attribution',
  ].join(', '),
  () => {
    // given
    using f = configurationFixture()
    const dbPath = join(f.root, 'crust.db')
    const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
    tracer.sessionStart('one', 'person', 'test')
    const entry = {
      runId: 'one',
      kind: 'steer' as const,
      text: 'words',
      from: 'person',
      at: '2026-01-01T00:00:00Z',
    }
    // when
    insertEngineerAction({ dbPath })(entry)
    insertEngineerAction({ dbPath })(entry)
    const events = tracer.eventsNamed('one', 'engineer_action')
    tracer.close()
    // then
    expect(events).toEqual(
      [1, 2].map(() => ({
        action: 'message',
        kind: 'steer',
        text: 'words',
        activity: '',
        from: 'person',
        at: entry.at,
      })),
    )
  },
)
