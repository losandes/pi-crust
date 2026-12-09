import { expect, test } from 'bun:test'
import { fail, succeed } from '@polyn/pi-crust-core/typedefs'
import { comment, issue, memory, params, section } from '../import-fixture.test'
import type { TImportPorts } from '../typedefs/work-source'
import { classifyImportSource } from './classify-import-source'
import { importWork } from './import-work'
import { SESSION_NOTE } from './plan-import'

for (const mode of [
  'only',
  'document',
  'duplicates',
  'no-target',
  'missing',
  'mixed',
] as const) {
  test(
    [
      `given a conversation import (${mode})`,
      'when recording the import',
      'it should preserve provenance without creating conversation documents',
    ].join(', '),
    () => {
      // given
      const fixture = memory()
      const conversation = {
        kind: 'pi-session',
        written: 'session.jsonl',
        path: '/work/session.jsonl',
      } as const
      fixture.files.set(conversation.path, 'session bytes')
      fixture.files.set('/work/source.md', section('Identify', 'criteria'))
      const document = {
        kind: 'document',
        written: 'source.md',
        path: 'source.md',
      } as const
      // when
      const result = importWork({
        ...fixture.ports,
        run: () =>
          succeed({ run_id: 'deadbeef', files: ['steering.md'], carried: [] }),
      })({
        ...params,
        fork:
          mode === 'no-target'
            ? undefined
            : { activity: 'build', sessionId: 'forked' },
        sources:
          mode === 'document'
            ? [document, conversation]
            : mode === 'duplicates'
              ? [conversation, { ...conversation, written: 'same.jsonl' }]
              : mode === 'missing'
                ? [{ ...conversation, path: '/missing' }]
                : mode === 'mixed'
                  ? [
                      conversation,
                      ...params.sources,
                      document,
                      { kind: 'run', written: 'deadbeef', runId: 'deadbeef' },
                    ]
                  : [conversation],
      })
      // then
      if (mode === 'no-target' || mode === 'missing') {
        expect(result.status).toBe('error')
        if (result.status === 'error')
          expect(result.error.message).toContain(
            mode === 'missing'
              ? '/missing does not exist'
              : 'no Activity was chosen to branch from the conversation',
          )
        expect(fixture.writes).toEqual([])
        return
      }
      expect(result.status).toBe('ok')
      if (result.status !== 'ok') return
      expect(
        result.data.sources.filter((source) => source.kind === 'pi-session'),
      ).toEqual([
        expect.objectContaining({
          address: conversation.path,
          session_id: 'source-session',
          sha256: 'sha',
          forked_session_id: 'forked',
          forked_activity: 'build',
        }),
      ])
      expect(result.data.notes_for_next_agent).toContain(SESSION_NOTE)
      if (mode === 'document' || mode === 'mixed') {
        expect(fixture.files.get('/work/handoff/identify.md')).toBe(
          'criteria\n',
        )
        expect(result.data.documents.length).toBe(mode === 'mixed' ? 3 : 1)
      } else {
        expect(result.data.artifacts).toEqual([])
        expect(result.data.documents).toEqual([])
        expect(result.data.comments).toEqual([])
        expect(result.data.unattributed).toEqual([])
        expect(fixture.writes).toEqual([])
      }
    },
  )
}

const references = (text: string) =>
  text.split(/\s+/).map((value) => {
    const result = classifyImportSource({
      runExists: () => true,
      sessionFile: (name) => succeed(`/work/${name.value}`),
    })(value)
    if (result.status === 'error') throw result.error
    return result.data
  })

for (const { name, sources, override, message } of [
  {
    name: 'SC8 unreadable issue S2',
    sources: references('#150'),
    override: { issue: () => fail(new Error('not found')) },
    message: 'cannot import #150: not found',
  },
  {
    name: 'SC8 repository failure S2',
    sources: references('#150'),
    override: { repository: () => fail(new Error('no repository')) },
    message: 'cannot import #150: no repository',
  },
  {
    name: 'different repository S3',
    sources: references('https://github.com/other/repo/issues/1'),
    override: {},
    message: 'it is in other/repo, and this run works in losandes/pi-crust',
  },
  {
    name: 'pull request S4',
    sources: references('#150'),
    override: {
      issue: () => succeed({ ...issue('text'), pull_request: true }),
    },
    message: 'it is a pull request',
  },
  {
    name: 'SC21 missing document S5',
    sources: references('missing.md'),
    override: {},
    message: 'cannot import missing.md: /work/missing.md does not exist',
  },
  {
    name: 'empty source S6',
    sources: references('#150'),
    override: { issue: () => succeed(issue('')) },
    message: 'carries no text to implement',
  },
] satisfies readonly Readonly<{
  name: string
  sources: Parameters<ReturnType<typeof importWork>>[0]['sources']
  override: Partial<TImportPorts>
  message: string
}>[]) {
  test(
    [
      `given ${name}`,
      'when importing',
      'it should stop without writing any file',
    ].join(', '),
    () => {
      // given
      const fixture = memory()
      // when
      const actual = importWork({ ...fixture.ports, ...override })({
        ...params,
        sources,
      })
      // then
      expect(actual.status).toBe('error')
      if (actual.status === 'error')
        expect(actual.error.message).toContain(message)
      expect(fixture.writes).toEqual([])
    },
  )
}

test(
  [
    'given no reference and no earlier work',
    'when importing',
    'it should require an explicit source without resolving a repository',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    // when
    const actual = importWork({
      ...fixture.ports,
      repository: () => {
        throw new Error('must not resolve')
      },
    })({ ...params, sources: [] })
    // then
    expect(actual).toEqual(
      fail(new Error('cannot import: no source was given')),
    )
    expect(fixture.writes).toEqual([])
  },
)

test(
  [
    'given identical issue references with different spellings',
    'when importing',
    'it should read a single source',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    // when
    const actual = importWork(fixture.ports)({
      ...params,
      sources: references(
        '#150 https://github.com/LOSANDES/pi-crust/issues/150 https://github.com/losandes/pi-crust/issues/150',
      ),
    })
    // then
    expect(actual.status).toBe('ok')
    expect(fixture.files.get('/work/handoff/plan.md')).toBe('The plan\n')
  },
)

test(
  [
    'given an explicit document source with issue references in its contents',
    'when importing from the process cwd',
    'it should ignore the contents as references and record document provenance',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    fixture.files.set('/cwd/source.md', section('Plan', 'edited #999'))
    // when
    const actual = importWork(fixture.ports)({
      ...params,
      sources: references('source.md'),
      cwd: '/cwd',
    })
    // then
    expect(actual.status).toBe('ok')
    if (actual.status === 'ok')
      expect(actual.data?.sources[0]).toMatchObject({
        kind: 'document',
        written: 'source.md',
        address: '/cwd/source.md',
        read_at: 'read',
        sha256: 'sha',
        head: 'head',
        differs_from_head: true,
      })
    expect(fixture.files.get('/work/handoff/plan.md')).toBe('edited #999\n')
  },
)

test(
  [
    'given SC20 duplicate document paths',
    'when resolving them against the command directory',
    'it should import the on-disk text once',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    fixture.files.set('/work/source.md', 'source bytes')
    // when
    const actual = importWork(fixture.ports)({
      ...params,
      sources: references('source.md ./source.md'),
    })
    // then
    expect(actual.status).toBe('ok')
    expect(fixture.files.get('/work/handoff/imported-work.md')).toBe(
      'source bytes',
    )
  },
)

test(
  [
    'given a protected source',
    'when importing',
    'it should stop before reading the document',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    // when
    const actual = importWork(fixture.ports)({
      ...params,
      sources: references('secret.md'),
      protectedFiles: ['*.md'],
    })
    // then
    expect(actual.status).toBe('error')
    if (actual.status === 'error')
      expect(actual.error.message).toBe(
        'cannot import secret.md: /work/secret.md is protected by protected_files',
      )
    expect(fixture.writes).toEqual([])
  },
)

test(
  [
    'given an external document',
    'when protection patterns match its basename',
    'it should still read the source',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    fixture.files.set('/other/source.md', 'outside')
    // when
    const actual = importWork(fixture.ports)({
      ...params,
      sources: references('/other/source.md'),
      protectedFiles: ['**'],
    })
    // then
    expect(actual.status).toBe('ok')
    expect(fixture.files.get('/work/handoff/imported-work.md')).toBe('outside')
  },
)

for (const removalFails of [false, true]) {
  test(
    [
      'given a failed second write with a partial file',
      `when undoing writes and removal failure is ${removalFails}`,
      'it should stop with S7 and attempt all removals',
    ].join(', '),
    () => {
      // given
      const fixture = memory(
        section('Identify', 'criteria') +
          section('Plan', 'plan') +
          section('Diagnosis', 'diagnosis'),
      )
      const ports: TImportPorts = {
        ...fixture.ports,
        write: (path, text) => {
          const result = fixture.ports.write(path, text)
          return path.endsWith('/plan.md')
            ? fail(new Error('disk full'))
            : result
        },
        remove: (path) => {
          if (removalFails && path.endsWith('/identify.md'))
            return fail(new Error('locked'))
          return fixture.ports.remove(path)
        },
      }
      // when
      const actual = importWork(ports)(params)
      // then
      expect(actual.status).toBe('error')
      if (actual.status === 'error')
        expect(actual.error.message).toBe(
          `cannot import #150: could not write /work/handoff/plan.md: disk full; removed ${removalFails ? 1 : 2} file(s) this import had written${removalFails ? '; could not remove /work/handoff/identify.md' : ''}`,
        )
      expect(fixture.files.has('/work/handoff/identify.md')).toBe(removalFails)
      expect(fixture.files.has('/work/handoff/plan.md')).toBe(false)
      expect(fixture.files.has('/work/handoff/diagnosis.md')).toBe(false)
      expect(fixture.writes).toEqual([
        '/work/handoff/identify.md',
        '/work/handoff/plan.md',
      ])
    },
  )
}

test(
  [
    'given a write that fails without creating its path',
    'when undoing',
    'it should remove only earlier files',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    // when
    const actual = importWork({
      ...fixture.ports,
      write: () => fail(new Error('denied')),
    })(params)
    // then
    expect(actual.status).toBe('error')
    expect(fixture.removes).toEqual([])
  },
)

test(
  [
    'given SC9 earlier whole-source work',
    'when the source changes',
    'it should preserve the earlier bytes and retain the new text separately',
  ].join(', '),
  () => {
    // given
    const fixture = memory('new text', [comment('answer')])
    fixture.files.set('/work/handoff/imported-work.md', 'earlier')
    // when
    const actual = importWork(fixture.ports)(params)
    // then
    expect(actual.status).toBe('ok')
    expect(fixture.files.get('/work/handoff/imported-work.md')).toBe('earlier')
    expect(
      fixture.files.get('/work/handoff/imported-unattributed.md'),
    ).toContain('new text')
  },
)

test(
  [
    'given two explicit sources',
    'when importing them together',
    'it should finish reading both before planning any destination',
  ].join(', '),
  () => {
    // given
    const fixture = memory()
    fixture.files.set('/work/a.md', section('Identify', 'criteria'))
    fixture.files.set('/work/b.md', section('Plan', 'plan'))
    let reads: readonly string[] = []
    const ports: TImportPorts = {
      ...fixture.ports,
      document: (path) => {
        reads = [...reads, path]
        return fixture.ports.document(path)
      },
      exists: (path) => {
        expect(reads).toEqual(['/work/a.md', '/work/b.md'])
        return fixture.ports.exists(path)
      },
    }
    // when
    const actual = importWork(ports)({
      ...params,
      sources: references('a.md b.md'),
    })
    // then
    expect(actual.status).toBe('ok')
  },
)

for (const mode of [
  'success',
  'collision',
  'write-failure',
  'seed-failure',
  'run-error',
  'run-empty',
  'run-only',
  'cleanup-failure',
] as const) {
  test(
    [
      'given several explicit sources',
      `when importing ${mode}`,
      'it should commit the whole import or remove only its own text files',
    ].join(', '),
    () => {
      // given
      const fixture = memory()
      fixture.files.set('/work/a.md', section('Identify', 'criteria'))
      fixture.files.set(
        '/work/b.md',
        section(mode === 'collision' ? 'Identify' : 'Plan', 'plan'),
      )
      let seeded: readonly string[] = []
      const ports: TImportPorts = {
        ...fixture.ports,
        run: () =>
          mode === 'run-error'
            ? fail(new Error('missing run'))
            : succeed({
                run_id: 'deadbeef',
                files: mode === 'run-empty' ? [] : ['steering.md'],
                carried: [],
              }),
        seedRun: (id) => {
          seeded = [...seeded, id]
          return mode === 'seed-failure' || mode === 'cleanup-failure'
            ? fail(new Error('seed removed its files'))
            : succeed(undefined)
        },
        write: (path, text) =>
          mode === 'write-failure' && path.endsWith('plan.md')
            ? fail(new Error('disk full'))
            : fixture.ports.write(path, text),
        remove: (path) =>
          mode === 'cleanup-failure'
            ? fail(new Error('locked'))
            : fixture.ports.remove(path),
      }
      // when
      const actual = importWork(ports)({
        ...params,
        sources: references(
          mode === 'run-only' || mode === 'run-empty' || mode === 'run-error'
            ? 'deadbeef'
            : 'a.md b.md deadbeef',
        ),
      })
      // then
      if (mode === 'success' || mode === 'run-only') {
        expect(actual.status).toBe('ok')
        expect(seeded).toEqual(['deadbeef'])
        if (actual.status === 'ok')
          expect(actual.data.sources).toHaveLength(mode === 'success' ? 3 : 1)
      } else {
        expect(actual.status).toBe('error')
        if (
          mode === 'collision' ||
          mode === 'run-error' ||
          mode === 'run-empty'
        )
          expect(fixture.writes).toEqual([])
        if (mode === 'write-failure') expect(seeded).toEqual([])
        if (mode === 'seed-failure') {
          expect(fixture.files.has('/work/handoff/identify.md')).toBe(false)
          expect(fixture.files.has('/work/handoff/plan.md')).toBe(false)
        }
        if (mode === 'cleanup-failure' && actual.status === 'error')
          expect(actual.error.message).toContain(
            'could not remove /work/handoff/plan.md, /work/handoff/identify.md',
          )
        expect(
          fixture.removes.some((path) => path.endsWith('steering.md')),
        ).toBe(false)
      }
    },
  )
}
