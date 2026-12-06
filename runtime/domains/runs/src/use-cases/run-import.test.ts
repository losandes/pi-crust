import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fail, succeed } from '../../../../../lib/typedefs'
import { crustConfigSchema } from '../../../../lib/contracts'
import { runWithTracer } from '../../../../testing/fake-activity'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import { shippedConfig } from '../../../../testing/shipped-layer'
import {
  restoreTerminal,
  silenceTerminal,
} from '../../../../testing/terminal-capture'
import { envelopeHistoryPath } from '../../../activities'
import type { TImportPorts } from '../../../imports'
import { runImport } from './run-import'

test(
  [
    'given a conversation and reserved fork',
    'when importing into a run',
    'it should save both session identities',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    const ports = {
      ...memory().ports,
      session: () => succeed({ session_id: 'original', sha256: 'sha' }),
    }
    // when
    const actual = await runImport(ports)({
      run: given.run,
      sources: [
        { kind: 'pi-session', written: 'source.jsonl', path: '/source.jsonl' },
      ],
      fork: { activity: 'identify', sessionId: 'reserved' },
      carry: [],
      chain: ['identify'],
    })
    // then
    expect(actual?.sources[0]).toMatchObject({
      session_id: 'original',
      forked_session_id: 'reserved',
      forked_activity: 'identify',
    })
    expect(
      JSON.parse(readFileSync(envelopeHistoryPath(given.run, 'import'), 'utf8'))
        .sources[0],
    ).toMatchObject({
      forked_session_id: 'reserved',
      forked_activity: 'identify',
    })
  },
)

const activities = shippedConfig().activities
const memory = (): Readonly<{ ports: TImportPorts }> => ({
  ports: {
    run: () => fail(new Error('unknown run')),
    seedRun: () => succeed(undefined),
    repository: () => succeed('owner/repo'),
    issue: () =>
      succeed({
        address: 'issue',
        posted_at: 'created',
        updated_at: 'updated',
        body: '---\n> _Handoff: Plan_\n---\n\nThe plan\n',
        pull_request: false,
        comments: [],
      }),
    document: () => fail(new Error('not a document test')),
    session: () => fail(new Error('not a session test')),
    exists: () => false,
    write: () => succeed(undefined),
    remove: () => succeed(undefined),
    now: () => 'read',
  },
})

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a local document and default import ports',
    'when importing inside the Activity Run',
    'it should compose live readers and the lazy run-source adapter',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    const path = join(given.dir, 'source.md')
    writeFileSync(path, '---\n> _Handoff: Plan_\n---\n\nThe live plan\n')
    // when
    const actual = await runImport()({
      run: given.run,
      sources: [{ kind: 'document', written: path, path }],
      carry: [],
      chain: ['build'],
      fork: undefined,
    })
    // then
    expect(actual?.documents[0]?.activity).toBe('plan')
  },
)

const fixture = (resume = false) => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-run-import-'))
  silenceTerminal()
  const cfg = crustConfigSchema.parse({
    defaults: { data_dir: dir },
    observability: {},
    activities,
  })
  const run = runWithTracer(dir, cfg, resume ? new Set(['import']) : undefined)
  return {
    dir,
    run,
    [Symbol.dispose]: () => {
      run.tracer.close()
      restoreTerminal()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test(
  [
    'given a source with work',
    'when the engine imports it',
    'it should record a code run an envelope and its replay file',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    const ports = memory().ports
    // when
    const actual = await runImport(ports)({
      run: given.run,
      sources: [
        { kind: 'github-issue', written: '#150', repository: '', number: 150 },
      ],
      carry: [],
      chain: ['build'],
      fork: undefined,
    })
    // then
    expect(actual?.documents[0]?.activity).toBe('plan')
    expect(given.run.tracer.activityRunsFor(given.run.runId)[0]).toMatchObject({
      status: 'success',
      params: { kind: 'code', owner: 'pi-crust', name: 'import' },
    })
    expect(
      JSON.parse(
        readFileSync(envelopeHistoryPath(given.run, 'import'), 'utf8'),
      ),
    ).toEqual({ output_type: 'ImportOutput', ...actual })
  },
)

test(
  [
    'given a failed source read',
    'when the engine imports it',
    'it should throw and leave a failed code run',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    const ports = { ...memory().ports, issue: () => fail(new Error('denied')) }
    // when, then
    await expect(
      runImport(ports)({
        run: given.run,
        sources: [
          {
            kind: 'github-issue',
            written: '#150',
            repository: '',
            number: 150,
          },
        ],
        carry: [],
        chain: ['build'],
        fork: undefined,
      }),
    ).rejects.toThrow('cannot import #150: denied')
    expect(given.run.tracer.activityRunsFor(given.run.runId)[0]).toMatchObject({
      status: 'fail',
      error: 'cannot import #150: denied',
    })
  },
)

for (const mode of ['stored', 'absent', 'invalid'] as const) {
  test(
    [
      'given SC10 a successful import being resumed',
      `when its history is ${mode}`,
      'it should replay without calling any import port',
    ].join(', '),
    async () => {
      // given
      using given = fixture(true)
      const source = memory()
      const original =
        mode === 'absent'
          ? undefined
          : await runImport(source.ports)({
              run: { ...given.run, claimResume: () => false },
              sources: [
                {
                  kind: 'github-issue',
                  written: '#150',
                  repository: '',
                  number: 150,
                },
              ],
              carry: [],
              chain: ['build'],
              fork: undefined,
            })
      if (mode === 'invalid')
        writeFileSync(envelopeHistoryPath(given.run, 'import'), 'invalid')
      const never = () => {
        throw new Error('port called during replay')
      }
      const ports = {
        run: never,
        seedRun: never,
        repository: never,
        issue: never,
        document: never,
        session: never,
        exists: never,
        write: never,
        remove: never,
        now: never,
      }
      // when, then
      const actual = runImport(ports)({
        run: given.run,
        sources: [
          {
            kind: 'github-issue',
            written: '#150',
            repository: '',
            number: 150,
          },
        ],
        carry: [],
        chain: ['build'],
        fork: undefined,
      })
      if (mode === 'invalid') await expect(actual).rejects.toThrow()
      else expect(await actual).toEqual(original)
    },
  )
}
