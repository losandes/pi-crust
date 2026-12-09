import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import { messageCommand } from './index'

for (const kind of ['steer', 'follow-up', 'abort'] as const)
  test(
    [
      'given a live run',
      `when sending ${kind}`,
      'it should queue one attributed message and trace one engineer action',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      const db = join(f.root, 'crust.db')
      const runDir = join(f.root, 'sessions', 'one')
      mkdirSync(runDir, { recursive: true })
      const tracer = createTracer(db, join(f.root, 'events.jsonl'))
      tracer.sessionStart('one', 'person', 'test')
      const command = messageCommand({
        live: () => true,
        engineer: () => 'person',
      })
      // when
      const actual = await runDefinition(command, {
        ...f.ports,
        env: { ...f.ports.env, CRUST_DB: db },
      })([
        'one',
        ...(kind === 'steer' ? [] : ['--kind', kind]),
        ...(kind === 'abort' ? [] : ['some', 'words']),
      ])
      const events = tracer.eventsNamed('one', 'engineer_action')
      tracer.close()
      // then
      expect(actual.code).toBe(0)
      expect(
        readFileSync(join(runDir, 'inbox.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line)),
      ).toEqual([
        {
          kind: kind === 'follow-up' ? 'follow_up' : kind,
          message: kind === 'abort' ? '' : 'some words',
          from: 'person',
          at: expect.any(String),
        },
      ])
      expect(events).toEqual([
        {
          action: 'message',
          kind,
          text: kind === 'abort' ? '' : 'some words',
          activity: '',
          from: 'person',
          at: expect.any(String),
        },
      ])
      expect(existsSync(join(runDir, 'context_handoff', 'steering.md'))).toBe(
        false,
      )
    },
  )

for (const situation of [
  'not-live',
  'empty',
  'both',
  'missing-file',
  'unknown-kind',
  'missing-run',
  'file',
] as const)
  test(
    [
      'given a message request',
      `when ${situation}`,
      'it should validate before any run write',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      const db = join(f.root, 'crust.db')
      const runDir = join(f.root, 'sessions', 'one')
      mkdirSync(runDir, { recursive: true })
      const tracer = createTracer(db, join(f.root, 'events.jsonl'))
      tracer.sessionStart('one', 'person', 'test')
      const file = join(f.root, 'text.md')
      writeFileSync(file, ' from file ')
      const command = messageCommand({
        live: () => situation !== 'not-live',
        engineer: () => 'person',
      })
      const argv =
        situation === 'empty'
          ? []
          : situation === 'both'
            ? ['words', '--file', file]
            : situation === 'missing-file'
              ? ['--file', './missing.md']
              : situation === 'unknown-kind'
                ? ['words', '--kind', 'other']
                : situation === 'file'
                  ? ['--file', file]
                  : ['words']
      // when
      const actual = await runDefinition(command, {
        ...f.ports,
        env: { ...f.ports.env, CRUST_DB: db },
      })([situation === 'missing-run' ? 'missing' : 'one', ...argv])
      const events = tracer.eventsNamed('one', 'engineer_action')
      tracer.close()
      // then
      expect(actual.code).toBe(
        situation === 'file' ? 0 : situation === 'missing-run' ? 1 : 2,
      )
      expect(events).toHaveLength(situation === 'file' ? 1 : 0)
      expect(existsSync(join(runDir, 'inbox.jsonl'))).toBe(situation === 'file')
      if (situation === 'not-live')
        expect(actual.warned.join('\n')).toContain(
          'use `crust resume one "<text>"`',
        )
      if (situation === 'missing-file')
        expect(actual.warned.join('\n')).toContain('./missing.md')
    },
  )
