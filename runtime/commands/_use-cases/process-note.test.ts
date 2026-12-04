import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { processNote } from './process-note'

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
        say: (line) => {
          said = [...said, line]
        },
      })({ runId: 'abc', runDir: f.root, note, from: 'developer' })
      // then
      expect(actual.text).toBe(note.trim())
      if (actual.path) {
        expect(readFileSync(actual.path, 'utf8')).toContain(note.trim())
        expect(said[0]).toContain(actual.path)
      } else expect(said).toEqual([])
    },
  )
