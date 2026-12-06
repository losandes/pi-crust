import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'smol-toml'
import {
  resolveRunDirectory,
  sessionsDirIn,
} from '../../../../../lib/run-directories'
import type { TStage } from '../../../../lib/contracts'
import { activityRunParams, planOutputSchema } from '../../../../lib/contracts'
import { configText, tomlText } from '../../../../testing/config-document'
import { SKIP_INTEGRATION } from '../../../../testing/integration'
import { shippedConfig } from '../../../../testing/shipped-layer'
import {
  restoreTerminal,
  silenceTerminal,
} from '../../../../testing/terminal-capture'
import type { TAgentPorts } from '../../../activities'
import { emptyUsage, type TPiRequest } from '../../../agents'
import { loadConfig } from '../../../config'
import { loadLifecycles } from '../../../planning'
import { createTracer, readRunState } from '../../../trace'
import { runWorkflow } from './run-workflow'

for (const conversation of [false, true]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given two serial agents',
      `when importing conversation=${conversation}`,
      'it should fork only the first and preserve both ordinary prompts',
    ].join(', '),
    async () => {
      // given
      using given = fixture(true)
      const source = join(given.dir, 'source.jsonl')
      const bytes = '{"type":"session","id":"original"}\n'
      writeFileSync(source, bytes)
      let requests: readonly TPiRequest[] = []
      const ports = {
        ...given.ports,
        run: (request: TPiRequest) => {
          requests = [...requests, request]
          return given.ports.run(request)
        },
      }
      const chain: readonly TStage[] = [
        { name: 'work', strategy: 'serial', activities: ['build', 'next'] },
      ]
      // when
      const actual = await given.run(
        chain,
        {
          imports: conversation
            ? [{ kind: 'pi-session', written: source, path: source }]
            : [],
          prompt: 'guidance',
        },
        ports,
      )
      // then
      expect(actual).toBe(0)
      expect(requests).toHaveLength(2)
      expect(requests[0]?.forkFrom).toBe(conversation ? source : undefined)
      expect(requests[1]?.forkFrom).toBeUndefined()
      expect(requests.map((request) => request.prompt)).toEqual([
        'rendered',
        'rendered',
      ])
      expect(requests.map((request) => request.systemPrompt)).toEqual([
        'rendered',
        'rendered',
      ])
      expect(given.received[0]?.prompt).toBe('guidance')
      if (conversation)
        expect(
          given
            .state()
            ?.envelopes.find((row) => row.output_type === 'ImportOutput')
            ?.payload.sources,
        ).toMatchObject([
          {
            session_id: 'original',
            forked_session_id: requests[0]?.sessionId,
            forked_activity: 'build',
          },
        ])
      expect(readFileSync(source, 'utf8')).toBe(bytes)
    },
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a concurrent first Stage and a conversation',
    'when starting the workflow',
    'it should refuse before recording any run',
  ].join(', '),
  async () => {
    // given
    using given = fixture(true)
    const source = join(given.dir, 'source.jsonl')
    writeFileSync(source, '{"type":"session","id":"original"}\n')
    // when, then
    await expect(
      given.run(
        [
          {
            name: 'parallel',
            strategy: 'concurrent',
            activities: ['build', 'next'],
          },
        ],
        { imports: [{ kind: 'pi-session', written: source, path: source }] },
      ),
    ).rejects.toThrow("Stage 'parallel' runs build, next concurrently")
    expect(given.state()).toBeUndefined()
    expect(given.received).toHaveLength(0)
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a forked agent that failed after its session was written',
    'when resuming with the source deleted',
    'it should continue the same session without another fork',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    const source = join(given.dir, 'source.jsonl')
    writeFileSync(source, '{"type":"session","id":"original"}\n')
    const imports = [
      { kind: 'pi-session', written: source, path: source },
    ] as const
    let requests: readonly TPiRequest[] = []
    await expect(
      given.run(
        stages,
        { imports },
        {
          ...given.ports,
          run: (request) => {
            requests = [...requests, request]
            mkdirSync(request.sessionDir, { recursive: true })
            writeFileSync(
              join(request.sessionDir, `x_${request.sessionId}.jsonl`),
              `${JSON.stringify({ type: 'session', id: request.sessionId })}\n`,
            )
            return Promise.reject(new Error('stopped after fork'))
          },
        },
      ),
    ).rejects.toThrow('stopped after fork')
    rmSync(source)
    // when
    const actual = await given.run(
      stages,
      { imports, resume: true },
      {
        ...given.ports,
        run: (request) => {
          requests = [...requests, request]
          return given.ports.run(request)
        },
      },
    )
    // then
    expect(actual).toBe(0)
    expect(requests).toHaveLength(2)
    expect(requests[0]?.forkFrom).toBe(source)
    expect(requests[1]?.forkFrom).toBeUndefined()
    expect(requests[1]?.sessionId).toBe(requests[0]?.sessionId)
    expect(
      given.state()?.activityRuns.filter((row) => row.name === 'import'),
    ).toHaveLength(1)
  },
)

const stages: readonly TStage[] = [
  { name: 'deliver', strategy: 'serial', activities: ['build'] },
]
const fixture = (withNext = false) => {
  const dir = mkdtempSync(join(tmpdir(), 'crust-workflow-import-'))
  const cwd = process.cwd()
  const environment = {
    machine: process.env.CRUST_MACHINE_CONFIG ?? '',
    data: process.env.CRUST_DATA_DIR ?? '',
  }
  const registry = shippedConfig().activities.filter(
    (activity) => activity.name !== 'build',
  )
  silenceTerminal()
  process.chdir(dir)
  execFileSync('git', ['init', '-q', '-b', 'test'], { cwd: dir })
  const source = join(dir, 'source.md')
  writeFileSync(source, '---\n> _Handoff: Plan_\n---\n\nfirst plan\n')
  execFileSync('git', ['add', 'source.md'], { cwd: dir })
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'fixture',
    ],
    { cwd: dir },
  )
  // biome-ignore lint/plugin/no-object-mutation: the fixture owns the process environment consumed by the config boundary
  process.env.CRUST_MACHINE_CONFIG = join(dir, 'absent-machine')
  // biome-ignore lint/plugin/no-object-mutation: the fixture owns the process environment consumed by the config boundary
  process.env.CRUST_DATA_DIR = ''
  const data = join(dir, 'data')
  const config = join(dir, 'pi-crust.toml')
  const system = join(dir, 'system.md')
  const user = join(dir, 'user.md')
  writeFileSync(system, 'system')
  writeFileSync(user, 'user')
  writeFileSync(
    config,
    configText({
      defaults: { data_dir: data },
      observability: {},
      agents: [
        {
          name: 'build',
          purpose: 'Build the requested work',
          model: 'test/model',
          tools: [],
          writes: [],
          prompts: dirname(system),
        },
      ],
      activities: [
        ...registry,
        ...(withNext
          ? [
              {
                name: 'next',
                purpose: 'Continue the work',
                output: 'genericOutput',
                model: 'test/model',
                tools: [],
                writes: [],
                prompts: dirname(system),
              },
            ]
          : []),
        {
          name: 'build',
          purpose: 'Build the requested work',
          output: 'genericOutput',
          model: 'test/model',
          tools: [],
          writes: [],
          prompts: dirname(system),
        },
      ],
    }),
  )
  const args: Parameters<typeof runWorkflow>[0] = {
    prompt: '',
    imports: [{ kind: 'document', written: 'source.md', path: 'source.md' }],
    config,
    runId: 'aa150001',
    base: undefined,
    resume: false,
    activities: undefined,
    lifecycle: undefined,
    models: undefined,

    commit: 'false',
    stream: false,
    trustLevel: '100',
    handoff: undefined,
    name: undefined,
  }
  const received = new Map<number, Readonly<Record<string, string>>>()
  const ports: TAgentPorts = {
    run: async () => ({
      text: JSON.stringify({ status: 'success', summary: 'built' }),
      returncode: 0,
      sessionId: '',
      tokens: 0,
      cost: 0,
      usage: emptyUsage,
      contextTokens: 0,
      contextWindow: 0,
    }),
    changed: () => [],
    untracked: () => [],
    snapshot: () => ({}),
    rev: () => '',
    head: () => '',
    history: () => () => [],
    content: () => ({ status: 'ok', data: {} }),
    render: (_path, variables) => {
      received.set(received.size, variables)
      return 'rendered'
    },
    savePrompt: (directory, name) => join(directory, name),
  }
  const run = (
    plan = stages,
    override: Partial<typeof args> = {},
    agent = ports,
  ) =>
    runWorkflow(
      { ...args, ...override },
      plan,
      agent,
      () => ({ provider: 'test', modelId: 'model' }),
      async () => false,
    )
  return {
    dir,
    source,
    args,
    ports,
    get received() {
      return [...received.values()]
    },
    run,
    get handoff() {
      return join(
        resolveRunDirectory({
          dbPath: join(data, 'crust.db'),
          sessionsDir: sessionsDirIn(data),
        })(args.runId ?? ''),
        'context_handoff',
      )
    },
    state: () => readRunState(join(data, 'crust.db'), args.runId),
    [Symbol.dispose]: () => {
      process.chdir(cwd)
      restoreTerminal()
      // biome-ignore lint/plugin/no-object-mutation: restore environment owned by this fixture
      process.env.CRUST_MACHINE_CONFIG = environment.machine
      // biome-ignore lint/plugin/no-object-mutation: restore environment owned by this fixture
      process.env.CRUST_DATA_DIR = environment.data
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

for (const lifecycle of ['ship', undefined]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given SC1 an imported plan on ${lifecycle ?? '--activities'}`,
      'when the builder starts',
      'it should receive the import as previous and upstream work',
    ].join(', '),
    async () => {
      // given
      using given = fixture()
      // when
      const actual = await given.run(
        stages,
        { lifecycle },
        {
          ...given.ports,
          render: (path, variables) => {
            expect(
              given.state()?.activityRuns.find((row) => row.name === 'import')
                ?.status,
            ).toBe('success')
            return given.ports.render(path, variables)
          },
        },
      )
      // then
      expect(actual).toBe(0)
      const rows = given.state()?.activityRuns ?? []
      const imported = rows.filter((row) => row.name === 'import')
      expect(imported).toHaveLength(1)
      expect(imported[0]?.seq).toBeLessThan(
        rows.find((row) => row.name === 'build')?.seq ?? 0,
      )
      expect(given.state()?.request).toBe('')
      expect(readFileSync(join(given.handoff, 'plan.md'), 'utf8')).toBe(
        'first plan\n',
      )
      expect(given.received[0]?.previous_envelope).toContain('plan.md')
      expect(given.received[0]?.previous_envelopes).toContain('## from import')
      expect(
        given
          .state()
          ?.envelopes.find(
            (envelope) => envelope.output_type === 'ImportOutput',
          )?.agent,
      ).toBe('import')
    },
  )
}

for (const request of ['missing.md', 'source.md other.md']) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given SC8 and SC21 an invalid source request',
      `when importing ${request}`,
      'it should fail before the builder starts',
    ].join(', '),
    async () => {
      // given
      using given = fixture()
      // when, then
      await expect(
        given.run(stages, {
          imports: request
            .split(' ')
            .map((path) => ({ kind: 'document', written: path, path })),
        }),
      ).rejects.toThrow(
        request === 'missing.md' ? 'does not exist' : 'does not exist',
      )
      expect(given.received).toHaveLength(0)
      expect(
        given.state()?.activityRuns.find((row) => row.name === 'import'),
      ).toMatchObject({ status: 'fail' })
    },
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given SC9 an earlier handoff plan',
    'when the source carries a replacement',
    'it should retain the earlier bytes and report present',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    mkdirSync(given.handoff, { recursive: true })
    writeFileSync(join(given.handoff, 'plan.md'), 'earlier bytes')
    // when
    await given.run()
    // then
    expect(readFileSync(join(given.handoff, 'plan.md'), 'utf8')).toBe(
      'earlier bytes',
    )
    expect(
      given
        .state()
        ?.envelopes.find((envelope) => envelope.output_type === 'ImportOutput')
        ?.payload.documents,
    ).toMatchObject([{ status: 'present' }])
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given SC10 a failed builder after import',
    'when resuming after a source edit',
    'it should replay the first import and not read the source',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    await expect(
      given.run(
        stages,
        {},
        {
          ...given.ports,
          run: () => Promise.reject(new Error('builder failed')),
        },
      ),
    ).rejects.toThrow('builder failed')
    const first = given.received[0]?.previous_envelope
    writeFileSync(given.source, 'changed source')
    // when
    const actual = await given.run(stages, { resume: true })
    // then
    expect(actual).toBe(0)
    expect(readFileSync(join(given.handoff, 'plan.md'), 'utf8')).toBe(
      'first plan\n',
    )
    expect(given.received.at(-1)?.previous_envelope).toBe(first)
    expect(
      given.state()?.activityRuns.filter((row) => row.name === 'import'),
    ).toHaveLength(1)
  },
)

for (const lifecycle of ['ship-outcome', undefined]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given SC4 request text mentioning an issue and a document',
      `when running ${lifecycle ?? '--activities'} without imports`,
      'it should hand the builder no upstream work',
    ].join(', '),
    async () => {
      // given
      using given = fixture()
      // when
      const actual = await given.run(
        [
          {
            name: 'build',
            strategy: 'serial',
            activities: ['build'],
          },
        ],
        { prompt: 'Implement #212 source.md', imports: [], lifecycle },
      )
      // then
      expect(actual).toBe(0)
      expect(given.received[0]?.previous_envelope).toBe('(none)')
      expect(
        given.state()?.activityRuns.filter((row) => row.name === 'import'),
      ).toHaveLength(0)
      expect(existsSync(join(given.handoff, 'imported-work.md'))).toBe(false)
    },
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given SC20 uncommitted source edits',
    'when importing',
    'it should use the on-disk bytes and record HEAD and digest',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    writeFileSync(given.source, '---\n> _Handoff: Plan_\n---\n\nedited plan\n')
    // when
    await given.run()
    // then
    expect(readFileSync(join(given.handoff, 'plan.md'), 'utf8')).toBe(
      'edited plan\n',
    )
    expect(
      given
        .state()
        ?.envelopes.find((envelope) => envelope.output_type === 'ImportOutput')
        ?.payload.sources,
    ).toMatchObject([
      {
        kind: 'document',
        differs_from_head: true,
        sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
        head: expect.stringMatching(/^[a-f0-9]{40}$/),
      },
    ])
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a configured Lifecycle and an explicit document import',
    'when loading its ordinary Activity stages',
    'it should deliver the imported plan to the builder',
  ].join(', '),
  async () => {
    // given
    using given = fixture()
    const path = given.args.config
    const repository = parse(readFileSync(path, 'utf8'))
    writeFileSync(
      path,
      tomlText({
        ...repository,
        lifecycles: {
          'ship-plan': {
            stages: [{ name: 'deliver', serial: ['build'] }],
          },
        },
      }),
    )
    // when
    const loaded = loadLifecycles(loadConfig(given.args.config))
    await given.run(loaded[0]?.stages ?? [])
    // then
    expect(given.received[0]?.previous_envelope).toContain('plan.md')
  },
)

for (const status of ['success', 'fail', 'waiting', 'running'] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given a source run with successful plan and failed build',
      `when importing source status ${status} and later resuming without it`,
      'it should carry documents replay plan and never reread a succeeded import',
    ].join(', '),
    async () => {
      // given
      using given = fixture()
      const dbPath = join(given.dir, 'data/crust.db')
      const sourceDir = join(given.dir, 'data/sessions/deadbeef')
      const handoff = join(sourceDir, 'context_handoff')
      mkdirSync(handoff, { recursive: true })
      mkdirSync(join(sourceDir, 'envelope-history/plan'), { recursive: true })
      mkdirSync(join(sourceDir, 'plan'), { recursive: true })
      writeFileSync(join(handoff, 'plan.md'), 'source plan bytes')
      writeFileSync(join(handoff, 'steering.md'), 'standing instructions')
      const envelope = planOutputSchema.parse({
        status: 'success',
        summary: 'carried plan',
        facts: [],
        decisions: [],
        assumptions: [],
        unresolved: [],
        risks: [],
        objective_met: { met: true, evidence: 'fixture' },
        regress_to: { activity: '', because: '' },
      })
      const recorded = JSON.stringify({
        output_type: 'PlanOutput',
        ...envelope,
      })
      writeFileSync(
        join(sourceDir, 'envelope-history/plan/envelope.json'),
        recorded,
      )
      writeFileSync(join(sourceDir, 'plan/envelope.json'), recorded)
      const tracer = createTracer(dbPath, join(sourceDir, 'events.jsonl'))
      tracer.sessionStart('deadbeef', 'tester', 'ship')
      const plan = {
        activity_run_id: 'source-plan',
        run_id: 'deadbeef',
        seq: 1,
        params: activityRunParams({
          name: 'plan',
          kind: 'agent',
          owner: 'plan',
          description: 'Plan the work',
        }),
        status: 'success' as const,
        error: undefined,
        started_at: 'now',
        ended_at: 'then',
      }
      tracer.activityRunUpsert(plan)
      tracer.envelopeRow(
        plan,
        'plan',
        'PlanOutput',
        JSON.stringify(envelope),
        true,
      )
      tracer.activityRunUpsert({
        ...plan,
        activity_run_id: 'source-build',
        seq: 2,
        params: activityRunParams({
          name: 'build',
          kind: 'agent',
          owner: 'build',
          description: 'Build the work',
        }),
        status: 'fail',
      })
      tracer.close()
      const writer = new Database(dbPath)
      writer.run('UPDATE sessions SET status = ? WHERE run_id = ?', [
        status,
        'deadbeef',
      ])
      writer.close()
      const before = readRunState(dbPath, 'deadbeef')
      const chain: readonly TStage[] = [
        { name: 'work', strategy: 'serial', activities: ['plan', 'build'] },
      ]
      const imports = [
        { kind: 'run' as const, written: 'deadbeef', runId: 'deadbeef' },
        { kind: 'document' as const, written: 'source.md', path: 'source.md' },
      ]
      // The document is unmarked so it does not collide with the run's plan.
      writeFileSync(given.source, 'additional notes')
      // when
      await expect(
        given.run(
          chain,
          { imports },
          {
            ...given.ports,
            run: () => Promise.reject(new Error('builder failed')),
          },
        ),
      ).rejects.toThrow('builder failed')
      // then
      expect(readFileSync(join(given.handoff, 'plan.md'), 'utf8')).toBe(
        'source plan bytes',
      )
      expect(readFileSync(join(given.handoff, 'steering.md'), 'utf8')).toBe(
        'standing instructions',
      )
      expect(given.received[0]?.previous_envelopes).toContain('carried plan')
      expect(
        given.state()?.activityRuns.filter((row) => row.name === 'plan'),
      ).toHaveLength(1)
      expect(readRunState(dbPath, 'deadbeef')).toEqual(before)
      const clean = new Database(dbPath)
      for (const table of ['events', 'envelopes', 'activity_runs', 'sessions'])
        clean.run(`DELETE FROM ${table} WHERE run_id = ?`, ['deadbeef'])
      clean.close()
      rmSync(sourceDir, { recursive: true, force: true })
      rmSync(given.source)
      expect(await given.run(chain, { imports, resume: true })).toBe(0)
      expect(given.received.at(-1)?.previous_envelopes).toContain(
        'carried plan',
      )
      expect(
        given.state()?.activityRuns.filter((row) => row.name === 'import'),
      ).toHaveLength(1)
    },
  )
}
