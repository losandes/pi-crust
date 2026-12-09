import { expect, test } from 'bun:test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { devNull } from 'node:os'
import { join } from 'node:path'
import { claimRunDirectory } from '@polyn/pi-crust-core/run-directories'
import { createTracer } from '../../domains/trace'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { defineArgs } from '../_args/arg-specs'
import { parseArgs } from '../_args/parse-args'
import { runArgSpec } from '../_args/run-args'
import { ONE_CONVERSATION_ONLY, runPlanned, runRequest } from './run-request'

for (const mode of [
  'flat',
  'registered',
  'same',
  'different',
  'unknown',
  'missing',
  'ambiguous',
  'unrecognised',
] as const) {
  test(
    [
      `given SC1 SC2 SC3 SC4 SC5 SC7 ${mode} pi-crust conversation import`,
      'when resolving a run request',
      'it should resolve a unique recorded conversation or return a usage error',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const db = join(f.root, 'crust.db')
      const sessionsDir = join(f.root, 'sessions')
      const id =
        mode === 'registered'
          ? 'crust-c739bd19-code-review-c598'
          : mode === 'unknown'
            ? 'crust-00000000-identify-abcd'
            : 'crust-458c6e45-identify-fb55'
      const runId = mode === 'registered' ? 'c739bd19' : '458c6e45'
      const agent = mode === 'registered' ? 'code-review' : 'identify'
      const runIds =
        mode === 'unknown' || mode === 'unrecognised'
          ? []
          : mode === 'ambiguous'
            ? [runId, 'aaaaaaaa']
            : [runId]
      const tracer = createTracer(db, join(f.root, 'events.jsonl'))
      try {
        for (const recordedId of runIds)
          tracer.sessionStart(recordedId, 'tester', 'run')
      } finally {
        tracer.close()
      }
      if (mode === 'registered')
        expect(
          claimRunDirectory({ dbPath: db, sessionsDir })(runId, [
            'owner',
            'group',
            'repo',
          ]).status,
        ).toBe('ok')
      const directory = join(
        sessionsDir,
        ...(mode === 'registered' ? ['owner', 'group', 'repo'] : []),
        runId,
        agent,
        'pi_sessions',
      )
      const source = join(directory, `date_${id}.jsonl`)
      const copy = join(
        sessionsDir,
        'aaaaaaaa',
        'build',
        'pi_sessions',
        `date_${id}.jsonl`,
      )
      if (mode !== 'missing' && mode !== 'unrecognised') {
        mkdirSync(directory, { recursive: true })
        writeFileSync(source, JSON.stringify({ type: 'session', id }))
      }
      if (mode === 'ambiguous') {
        mkdirSync(join(copy, '..'), { recursive: true })
        writeFileSync(copy, JSON.stringify({ type: 'session', id }))
      }
      const otherId = '01a23c6d-bcf2-7025-8c39-47fd910e7a2a'
      const piStore = join(f.root, 'pi-store')
      if (mode === 'different') {
        mkdirSync(piStore, { recursive: true })
        writeFileSync(join(piStore, `date_${otherId}.jsonl`), '{}')
      }
      const written = mode === 'unrecognised' ? 'crust-not-a-session' : id
      const parsed = parseArgs(defineArgs(runArgSpec))([
        '--config',
        f.config,
        '--import',
        written,
        ...(mode === 'same'
          ? ['--import', source]
          : mode === 'different'
            ? ['--import', otherId]
            : []),
      ])
      if (parsed.status === 'error') throw new Error('fixture')
      // when
      const actual = runRequest({
        ...f.ports,
        env: { ...f.ports.env, PI_CODING_AGENT_SESSION_DIR: piStore },
      })(parsed.data)
      // then
      if (mode === 'flat' || mode === 'registered' || mode === 'same') {
        expect(actual.status).toBe('ok')
        if (actual.status !== 'ok') return
        expect(actual.data.imports[0]).toEqual({
          kind: 'pi-session',
          written: id,
          path: source,
        })
        if (mode === 'same') {
          expect(actual.data.imports).toHaveLength(2)
          expect(actual.data.imports[1]).toEqual({
            kind: 'pi-session',
            written: source,
            path: source,
          })
        }
      } else {
        expect(actual.status).toBe('error')
        if (actual.status !== 'error') return
        expect(actual.error.kind).toBe('usage')
        expect(actual.error.messages).toHaveLength(1)
        const message = actual.error.messages[0] ?? ''
        if (mode === 'unknown' || mode === 'missing') {
          expect(message).toContain(id)
          expect(message).toContain('no pi conversation has that session id')
          expect(message).toContain(db)
          expect(message).toContain(sessionsDir)
        } else if (mode === 'ambiguous') {
          expect(message).toContain(
            `2 pi conversations have that session id (${[source, copy].toSorted().join(', ')})`,
          )
          expect(message.endsWith('Name one by its .jsonl path.')).toBe(true)
        } else if (mode === 'different')
          expect(actual.error.messages).toEqual([
            ONE_CONVERSATION_ONLY(id, otherId),
          ])
        else {
          expect(message).toContain('not a source this command can import')
          expect(message).toContain(
            'crust-<run id>-<agent>-<four hex characters>',
          )
        }
      }
    },
  )
}

for (const mode of [
  'flat',
  'nested',
  'missing',
  'ambiguous',
  'missing-path',
  'two',
  'same',
  'recorded',
] as const) {
  test(
    [
      `given ${mode} conversation imports`,
      'when resolving a run request',
      'it should enforce one resolvable conversation before starting',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const store = join(f.root, 'store')
      const id = '01a23c6d-bcf2-7025-8c39-47fd910e7a2a'
      const secondId = '01a23c6d-bcf2-7025-8c39-47fd910e7a2b'
      mkdirSync(join(store, 'project'), { recursive: true })
      const source = join(
        mode === 'nested' ? join(store, 'project') : store,
        `date_${id}.jsonl`,
      )
      if (mode !== 'missing' && mode !== 'missing-path')
        writeFileSync(source, '{}')
      if (mode === 'ambiguous')
        writeFileSync(join(store, 'project', `date_${id}.jsonl`), '{}')
      if (mode === 'two')
        writeFileSync(join(store, `date_${secondId}.jsonl`), '{}')
      if (mode === 'recorded') {
        const tracer = createTracer(
          join(f.root, 'crust.db'),
          join(f.root, 'events.jsonl'),
        )
        tracer.sessionStart('deadbeef', 'tester', 'run')
        tracer.activityRunUpsert({
          activity_run_id: 'import',
          run_id: 'deadbeef',
          seq: 1,
          params: {
            name: 'import',
            kind: 'code',
            owner: 'pi-crust',
            description: '',
          },
          status: 'success',
          error: undefined,
          started_at: undefined,
          ended_at: undefined,
        })
        tracer.close()
        rmSync(store, { recursive: true, force: true })
      }
      const parsed = parseArgs(defineArgs(runArgSpec))([
        '--config',
        f.config,
        '--import',
        mode === 'missing-path' ? join(store, 'missing.jsonl') : id,
        ...(mode === 'two'
          ? ['--import', secondId]
          : mode === 'same'
            ? ['--import', source]
            : []),
        ...(mode === 'recorded' ? ['--resume', '--run-id', 'deadbeef'] : []),
      ])
      if (parsed.status === 'error') throw new Error('fixture')
      // when
      const result = runRequest({
        ...f.ports,
        env: { ...f.ports.env, PI_CODING_AGENT_SESSION_DIR: store },
      })(parsed.data)
      // then
      if (['missing', 'ambiguous', 'missing-path', 'two'].includes(mode)) {
        expect(result.status).toBe('error')
        if (result.status !== 'error') return
        const message = result.error.messages.join(' ')
        expect(message).toContain(
          mode === 'two'
            ? 'a run can branch from only one conversation'
            : mode === 'missing-path'
              ? join(store, 'missing.jsonl')
              : `${store}/*_${id}.jsonl and ${store}/*/*_${id}.jsonl`,
        )
      } else {
        expect(result.status).toBe('ok')
        if (result.status === 'ok')
          expect(result.data.imports[0]).toMatchObject({
            kind: 'pi-session',
            path: mode === 'recorded' ? '' : source,
          })
      }
    },
  )
}

for (const mode of [
  'inline',
  'path',
  'file',
  'typed',
  'outside',
  'environment',
  'default',
  'base',
  'scope',
] as const)
  test(
    [
      `given a run request ${mode}`,
      'when resolved',
      'it should preserve options and resolve only prompt and configuration selection',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const file = join(f.root, 'request.md')
      writeFileSync(file, 'file contents')
      const parsed = parseArgs(defineArgs(runArgSpec))([
        ...(mode === 'file'
          ? ['--file', file]
          : mode === 'path'
            ? [file]
            : ['inline prompt']),
        ...(mode === 'typed' ? ['--config', 'typed.toml'] : []),
        ...(mode === 'base' || mode === 'scope' ? ['--base', 'old'] : []),
        ...(mode === 'scope' ? ['--scope', 'new'] : []),
        '--run-id',
        'abc',
        '--resume',
        '--activities',
        'work',
        '--model',
        'work=test/x',
        '--commit',
        'false',
        '--stream',
        '--trust-level',
        'high',
        '--handoff',
        'docs',
        '--name',
        'label',
      ])
      if (parsed.status === 'error') throw new Error('invalid fixture')
      const ports = {
        repositoryRoot: mode === 'outside' ? undefined : f.root,
        env: mode === 'environment' ? { CRUST_CONFIG: 'environment.toml' } : {},
      }
      // when
      const result = runRequest(ports)(parsed.data)
      if (result.status === 'error')
        throw new Error(result.error.messages.join(', '))
      const actual = result.data
      // then
      expect(actual.prompt).toBe(
        mode === 'file'
          ? 'file contents'
          : mode === 'path'
            ? file
            : 'inline prompt',
      )
      expect(actual.config).toBe(
        mode === 'typed'
          ? 'typed.toml'
          : mode === 'outside'
            ? devNull
            : mode === 'environment'
              ? 'environment.toml'
              : 'pi-crust.toml',
      )
      expect(actual.base).toBe(
        mode === 'scope' ? 'new' : mode === 'base' ? 'old' : undefined,
      )
      expect(actual).toMatchObject({
        runId: 'abc',
        resume: true,
        activities: 'work',
        lifecycle: undefined,
        models: 'work=test/x',
        commit: 'false',
        stream: true,
        trustLevel: 'high',
        handoff: 'docs',
        name: 'label',
      })
    },
  )
for (const invalid of [false, true])
  test(
    [
      `given a planned request invalid=${invalid}`,
      'when planned',
      'it should invoke the runner or return its configuration diagnostic',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      const parsed = parseArgs(defineArgs(runArgSpec))([
        'request',
        '--config',
        f.config,
        ...(invalid ? ['--lifecycle', 'absent'] : ['--activities', 'work']),
      ])
      if (parsed.status === 'error') throw new Error('fixture')
      const result = runRequest(f.ports)(parsed.data)
      if (result.status === 'error') throw new Error('fixture')
      const request = result.data
      let calls: unknown[] = []
      let warned: readonly string[] = []
      // when
      const actual = await runPlanned({
        runWorkflow: (...args) => {
          calls = [...calls, args]
          return Promise.resolve(7)
        },
        warn: (line) => {
          warned = [...warned, line]
        },
      })(request)
      // then
      expect(actual).toBe(invalid ? 2 : 7)
      expect(calls).toHaveLength(invalid ? 0 : 1)
      if (invalid) {
        expect(warned).toHaveLength(1)
        expect(warned[0]).toContain('unknown lifecycle')
      } else expect((calls[0] as readonly unknown[])[0]).toBe(request)
    },
  )

for (const scenario of [
  { argv: [], error: 'a request or an import is required' },
  { argv: ['words', '--file', 'missing.md'], error: 'not both' },
  { argv: ['--file', '/no-such-request-file'], error: 'cannot read --file' },
  { argv: ['--import', 'no.txt'], error: 'Accepted forms:' },
  { argv: ['--import', '0000beef'], error: 'no run has that id' },
  {
    argv: ['--resume', '--import', 'deadbeef', '--import', 'cafebabe'],
    error: 'names two earlier runs',
  },
  { argv: ['--import', '#212', '--import', 'review.md'], error: '' },
  {
    argv: ['--resume', '--import', 'deadbeef', '--import', 'deadbeef'],
    error: '',
  },
]) {
  test(
    [
      'given optional text and imports',
      `when resolving ${scenario.argv.join(' ')}`,
      'it should validate before a workflow starts',
    ].join(', '),
    () => {
      // given
      using f = configurationFixture()
      const parsed = parseArgs(defineArgs(runArgSpec))([
        ...scenario.argv,
        '--config',
        f.config,
      ])
      if (parsed.status === 'error') throw new Error('fixture')
      // when
      const actual = runRequest({
        ...f.ports,
        env: {
          CRUST_DATA_DIR: join(f.root, 'data'),
          CRUST_DB: join(f.root, 'crust.db'),
        },
      })(parsed.data)
      // then
      if (scenario.error === '') {
        expect(actual.status).toBe('ok')
        if (actual.status === 'ok') {
          expect(actual.data.prompt).toBe('')
          expect(actual.data.imports).toHaveLength(2)
        }
      } else {
        expect(actual.status).toBe('error')
        if (actual.status === 'error')
          expect(actual.error.messages.join(' ')).toContain(scenario.error)
      }
    },
  )
}
