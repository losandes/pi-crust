import { expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ENGINEER_ACTION_FILENAME } from '../../../lib/engineer-actions/index'
import { resumeRecordedRun } from '../../domains/runs'
import { createTracer, readRunState } from '../../domains/trace'
import type { TRevises } from '../../lib/contracts'
import {
  configurationFixture,
  invokeDefinition,
} from '../../testing/definition-fixture.test'
import { SKIP_INTEGRATION } from '../../testing/integration'
import { runDefinition } from '../../testing/run-command'
import {
  restoreTerminal,
  silenceTerminal,
} from '../../testing/terminal-capture'
import { tokenRepo } from '../../testing/token-repo'
import { renderEntry } from '../_args/render-usage'
import { resumeCommand } from './index'

for (const { kind, argv, message } of [
  {
    kind: 'acceptance',
    argv: ['--decision', 'end', '--status', 'running'],
    message: '--status must be success, fail or stopped',
  },
  {
    kind: 'escalated',
    argv: ['--decision', 'approve', '--status', 'success'],
    message: '--status applies only with --decision end',
  },
  {
    kind: 'escalated',
    argv: ['--decision', 'answer', 'words', '--status', 'success'],
    message: '--status applies only with --decision end',
  },
  {
    kind: 'escalated',
    argv: ['--decision', 'reject', 'words', '--status', 'success'],
    message: '--status applies only with --decision end',
  },
  {
    kind: 'delivery',
    argv: ['--status', 'success'],
    message: '--status applies only with --decision end',
  },
]) {
  test(
    [
      `given a ${kind} wait`,
      `when refusing ${argv.join(' ')}`,
      `it should leave the run waiting without a decision`,
    ].join(', '),
    async () => {
      // given
      using f = stoppedFixture(kind)
      let resumed = false
      const command = resumeCommand({
        engineer: () => 'person',
        resume: () => {
          resumed = true
          return { started: true, command: 'fixture', reason: '' }
        },
      })
      // when
      const actual = await runDefinition(command, f.ports)(['one', ...argv])
      // then
      expect(actual.code).toBe(2)
      expect(actual.warned.join('\n')).toContain(message)
      expect(f.tracer.eventsNamed('one', 'developer_note')).toEqual([])
      expect(existsSync(join(f.runDir, ENGINEER_ACTION_FILENAME))).toBe(false)
      expect(resumed).toBe(false)
      expect(readRunState(f.tracer.dbPath, 'one')?.status).toBe('waiting')
    },
  )
}

for (const status of [undefined, 'success', 'fail', 'stopped'] as const) {
  test(
    [
      `given an acceptance wait`,
      `when ending with status ${status}`,
      `it should persist ${status ?? 'stopped'} and propagate the attached exit code`,
    ].join(', '),
    async () => {
      // given
      using f = stoppedFixture('acceptance')
      const finalStatus = status ?? 'stopped'
      const code =
        finalStatus === 'success' ? 0 : finalStatus === 'fail' ? 1 : 5
      const command = resumeCommand({
        engineer: () => 'person',
        resume: () => ({
          started: true,
          command: 'fixture',
          reason: '',
          finished: Promise.resolve(code),
        }),
      })
      // when
      const actual = await runDefinition(
        command,
        f.ports,
      )([
        'one',
        '--decision',
        'end',
        ...(status === undefined ? [] : ['--status', status]),
      ])
      // then
      expect(actual.code).toBe(code)
      expect(f.tracer.eventsNamed('one', 'developer_note')).toEqual([
        expect.objectContaining({ label: 'end', status: finalStatus }),
      ])
    },
  )
}

test(
  [
    'given an acceptance wait',
    'when approving',
    'it should record no end status',
  ].join(', '),
  async () => {
    // given
    using f = stoppedFixture('acceptance')
    const command = resumeCommand({
      engineer: () => 'person',
      resume: () => ({ started: true, command: 'fixture', reason: '' }),
    })
    // when
    const actual = await runDefinition(
      command,
      f.ports,
    )(['one', '--decision', 'approve'])
    // then
    expect(actual.code).toBe(0)
    expect(
      f.tracer.eventsNamed('one', 'developer_note').at(-1),
    ).not.toHaveProperty('status')
  },
)

test(
  [
    'given resume help',
    'when rendered',
    'it should explain the status flag and its constraint',
  ].join(', '),
  () => {
    // given
    const command = resumeCommand({
      engineer: () => 'person',
      resume: () => ({ started: false, command: '', reason: '' }),
    })
    // when
    const actual = renderEntry(command).join('\n')
    // then
    expect(actual).toContain('--status success|fail|stopped')
    expect(actual).toContain(
      'continue or end a waiting run; end records the run as stopped unless --status names another status',
    )
    expect(actual).toContain(
      'the status an ended run is recorded with; accepted only with --decision end, where it defaults to stopped',
    )
  },
)

const stoppedFixture = (kind: string, waiting = true, revises?: TRevises) => {
  const f = configurationFixture()
  const dbPath = join(f.root, 'crust.db')
  const runDir = join(f.root, 'sessions', 'one')
  const handoff = join(runDir, 'context_handoff')
  mkdirSync(handoff, { recursive: true })
  const steering = join(handoff, 'steering.md')
  writeFileSync(steering, 'existing\n')
  const tracer = createTracer(dbPath, join(f.root, 'events.jsonl'))
  tracer.sessionStart('one', 'person', 'test')
  if (kind !== '')
    tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'human_gate_open',
      payload: {
        kind,
        activity: 'build',
        ...(revises === undefined ? {} : { revises }),
      },
    })
  if (waiting) tracer.sessionWaiting('one')
  else tracer.sessionFinish('one', false)
  return {
    ...f,
    tracer,
    steering,
    runDir,
    ports: { ...f.ports, env: { ...f.ports.env, CRUST_DB: dbPath } },
    [Symbol.dispose]: () => {
      tracer.close()
      f[Symbol.dispose]()
    },
  }
}

for (const scenario of [
  {
    name: 'both inputs',
    kind: 'escalated',
    argv: ['words', '--file', 'anything'],
  },
  {
    name: 'unreadable file',
    kind: 'escalated',
    argv: ['--file', './missing.md'],
  },
  {
    name: 'acceptance without revision target',
    kind: 'acceptance',
    argv: ['--decision', 'reject'],
  },
  {
    name: 'not waiting',
    kind: 'plan',
    waiting: false,
    argv: ['--decision', 'approve'],
  },
  {
    name: 'delivery reject',
    kind: 'delivery',
    argv: ['--decision', 'reject', 'try again'],
    message: 'nothing was judged',
  },
  {
    name: 'plan reject needs text',
    kind: 'plan',
    argv: ['--decision', 'reject'],
    message: 'needs text at a plan wait',
  },
  {
    name: 'acceptance reject needs text',
    kind: 'acceptance',
    revises: { activity: 'build', run: 'revise', reviews: ['review'] },
    argv: ['--decision', 'reject'],
    message: 'needs text at a acceptance wait',
  },
  {
    name: 'reject while not waiting',
    kind: 'plan',
    waiting: false,
    argv: ['--decision', 'reject', 'repair'],
    message: 'not waiting for a decision',
  },
  { name: 'missing decision', kind: 'escalated', argv: [] },
  { name: 'no recorded wait', kind: '', argv: [] },
  {
    name: 'delivery approve',
    kind: 'delivery',
    argv: ['--decision', 'approve'],
  },
  {
    name: 'delivery answer',
    kind: 'delivery',
    argv: ['--decision', 'answer', 'words'],
  },
  {
    name: 'unknown wait answer',
    kind: 'other',
    argv: ['--decision', 'answer', 'words'],
  },
  {
    name: 'empty answer',
    kind: 'escalated',
    argv: ['--decision', 'answer', '  '],
  },
  {
    name: 'unknown decision',
    kind: 'escalated',
    argv: ['--decision', 'other'],
  },
])
  test(
    [
      'given a stopped run',
      `when refusing ${scenario.name}`,
      'it should exit usage before any write or resume',
    ].join(', '),
    async () => {
      // given
      using f = stoppedFixture(
        scenario.kind,
        scenario.waiting ?? true,
        scenario.revises,
      )
      let resumed = false
      const command = resumeCommand({
        engineer: () => 'Andrew Wright',
        resume: () => {
          resumed = true
          return { started: true, command: '', reason: '' }
        },
      })
      // when
      const result = await runDefinition(
        command,
        f.ports,
      )(['one', ...scenario.argv])
      // then
      expect(result.code).toBe(2)
      if (scenario.message !== undefined)
        expect(result.warned.join('\n')).toContain(scenario.message)
      expect(resumed).toBe(false)
      expect(readFileSync(f.steering, 'utf8')).toBe('existing\n')
      expect(f.tracer.eventsNamed('one', 'developer_note')).toEqual([])
      expect(existsSync(join(f.runDir, ENGINEER_ACTION_FILENAME))).toBe(false)
    },
  )

test(
  [
    'given two successive waits',
    'when answer and approve carry text',
    'it should keep both attributed entries oldest first',
  ].join(', '),
  async () => {
    // given
    using f = stoppedFixture('escalated')
    const command = resumeCommand({
      engineer: () => 'Andrew Wright',
      resume: () => ({ started: true, command: 'fixture', reason: '' }),
    })
    // when
    const first = await runDefinition(
      command,
      f.ports,
    )(['one', '--decision', 'answer', 'first answer'])
    f.tracer.event({
      run_id: 'one',
      type: 'log',
      name: 'human_gate_open',
      payload: { kind: 'acceptance' },
    })
    const second = await runDefinition(
      command,
      f.ports,
    )(['one', '--decision', 'approve', 'ship it'])
    // then
    expect([first.code, second.code]).toEqual([0, 0])
    expect(readFileSync(f.steering, 'utf8')).toMatch(
      /existing\n[\s\S]*## answer — Andrew Wright, \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n\nfirst answer\n[\s\S]*## approve — Andrew Wright, \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n\nship it\n/,
    )
    expect(
      f.tracer.eventsNamed('one', 'developer_note').map((event) => event.label),
    ).toEqual(['answer', 'approve'])
  },
)

test(
  [
    'given an escalated wait and an answer file',
    'when resuming with --file',
    'it should record the trimmed answer with the injected engineer name',
  ].join(', '),
  async () => {
    // given
    using f = stoppedFixture('escalated')
    const path = join(f.root, 'answer.md')
    writeFileSync(path, '  The retention window is 90 days.\n')
    const command = resumeCommand({
      engineer: () => 'Andrew Wright',
      resume: () => ({ started: true, command: 'fixture', reason: '' }),
    })
    // when
    const actual = await runDefinition(command, {
      ...f.ports,
      env: { ...f.ports.env, USER: 'not-the-attribution' },
    })(['one', '--decision', 'answer', '--file', path])
    // then
    expect(actual.code).toBe(0)
    expect(f.tracer.eventsNamed('one', 'developer_note')).toEqual([
      expect.objectContaining({
        label: 'answer',
        note: 'The retention window is 90 days.',
        from: 'Andrew Wright',
        recorded: f.steering,
      }),
    ])
    expect(readFileSync(f.steering, 'utf8')).toContain(
      'The retention window is 90 days.',
    )
  },
)

for (const scenario of [
  { kind: 'delivery', decision: undefined },
  { kind: 'acceptance', decision: 'approve' },
  { kind: '', decision: 'end' },
])
  test(
    [
      'given a waiting run',
      `when choosing ${scenario.decision ?? 'retry'} at ${scenario.kind}`,
      'it should record the action and resume without appending empty text',
    ].join(', '),
    async () => {
      // given
      using f = stoppedFixture(scenario.kind)
      let resumed = false
      const command = resumeCommand({
        engineer: () => 'person',
        resume: () => {
          resumed = true
          return {
            started: true,
            command: 'fixture',
            reason: '',
            finished: Promise.resolve(7),
          }
        },
      })
      // when
      const actual = await runDefinition(
        command,
        f.ports,
      )([
        'one',
        ...(scenario.decision === undefined
          ? []
          : ['--decision', scenario.decision]),
      ])
      // then
      expect(actual.code).toBe(7)
      expect(resumed).toBe(true)
      expect(readFileSync(f.steering, 'utf8')).toBe('existing\n')
      expect(f.tracer.eventsNamed('one', 'developer_note')).toHaveLength(
        scenario.decision === undefined ? 0 : 1,
      )
    },
  )

for (const text of ['', '  repair retry  '])
  test(
    [
      'given an escalated wait with earlier steering',
      `when rejecting with "${text}"`,
      'it should record one attributed note and target the asker before resuming',
    ].join(', '),
    async () => {
      // given
      using f = stoppedFixture('escalated')
      let pending: unknown
      const command = resumeCommand({
        engineer: () => 'alice',
        resume: () => {
          pending = JSON.parse(
            readFileSync(join(f.runDir, ENGINEER_ACTION_FILENAME), 'utf8'),
          )
          expect(f.tracer.eventsNamed('one', 'developer_note')).toHaveLength(1)
          return { started: true, command: 'fixture', reason: '' }
        },
      })
      // when
      const actual = await runDefinition(
        command,
        f.ports,
      )(['one', '--decision', 'reject', text])
      // then
      expect(actual.code).toBe(0)
      expect(pending).toMatchObject({
        action: 'reject',
        activity: 'build',
        text: text.trim(),
      })
      expect(f.tracer.eventsNamed('one', 'developer_note')).toEqual([
        expect.objectContaining({
          label: 'reject',
          note: text.trim(),
          from: 'alice',
        }),
      ])
      const steering = readFileSync(f.steering, 'utf8')
      if (text === '') expect(steering).toBe('existing\n')
      else {
        expect(steering).toMatch(/^existing\n[\s\S]*## reject — alice, /)
        expect(steering.split('## reject —')).toHaveLength(2)
        expect(steering).toContain('repair retry')
      }
    },
  )

let captured: Readonly<{ said: readonly string[]; warned: readonly string[] }> =
  { said: [], warned: [] }
const main = (argv: readonly string[]) =>
  invokeDefinition(
    resumeCommand({
      engineer: () => 'person',
      resume: (dir, attachment) =>
        resumeRecordedRun(dir, attachment, join(process.cwd(), 'resumed.ts')),
    }),
    {},
    (result) => {
      captured = result
    },
  )(argv)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a stopped registered run',
    'when resuming with a note',
    'it should use only the registered files',
  ].join(', '),
  async () => {
    // given
    const { Database } = await import('bun:sqlite')
    const { cpSync } = await import('node:fs')
    using fixture = tokenRepo()
    const dir = join(
      fixture.dataDir,
      'sessions',
      'group',
      'subgroup',
      'repo',
      fixture.runId,
    )
    cpSync(fixture.sessionDir, dir, { recursive: true })
    const db = new Database(fixture.dbPath)
    db.run('INSERT INTO run_directories VALUES (?, ?)', [
      fixture.runId,
      'group/subgroup/repo',
    ])
    db.close()
    // when
    const result = fixture.invoke('resume', [fixture.runId, 'registered note'])
    // then
    expect(result.exitCode).toBe(0)
    expect(result.stdout.toString()).toContain('resumed:')
    expect(
      readFileSync(join(dir, 'context_handoff', 'steering.md'), 'utf8'),
    ).toContain('registered note')
    expect(
      existsSync(join(fixture.sessionDir, 'context_handoff', 'steering.md')),
    ).toBe(false)
  },
)

for (const one of [
  { name: 'token configuration', options: {}, note: false },
  { name: 'resume note', options: {}, note: true },
  { name: 'linked worktree', options: { linked: true }, note: false },
  {
    name: 'data directory override',
    options: { overrideData: true },
    note: true,
  },
  { name: 'store override', options: { overrideDb: true }, note: true },
  { name: 'relative configuration', options: { relative: true }, note: false },
]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given resume with ${one.name}`,
      'when resuming a stopped run',
      'it should use the resolved store and the independent session directory',
    ].join(', '),
    () => {
      // given
      using fixture = tokenRepo(one.options)
      writeFileSync(
        join(fixture.root, 'resumed.ts'),
        `import { readFileSync, writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(fixture.root, 'pending.json'))}, readFileSync(${JSON.stringify(join(fixture.sessionDir, ENGINEER_ACTION_FILENAME))}));\nwriteFileSync(${JSON.stringify(join(fixture.root, 'resumed.json'))}, JSON.stringify(process.argv.slice(2)));`,
      )
      const note = 'continue with the corrected configuration'
      const args = [fixture.runId, ...(one.note ? ['--', note] : [])]

      // when
      const child = fixture.invoke('resume', args)
      const output = child.stdout.toString()

      // then
      expect(child.exitCode).toBe(0)
      expect(
        JSON.parse(readFileSync(join(fixture.root, 'pending.json'), 'utf8')),
      ).toMatchObject({
        action: 'resume',
        text: one.note ? note : '',
        activity: '',
        at: expect.any(String),
      })
      expect(output).toContain('resumed:')
      expect(output).not.toContain('no run')
      expect(
        JSON.parse(readFileSync(join(fixture.root, 'resumed.json'), 'utf8')),
      ).toEqual(['run', '--run-id', fixture.runId, '--resume'])
      expect(existsSync(join(fixture.root, '{primary_worktree}'))).toBe(false)
      if (one.note) {
        const steering = join(
          fixture.sessionDir,
          'context_handoff',
          'steering.md',
        )
        expect(output).toContain(`note recorded in ${steering}`)
        expect(readFileSync(steering, 'utf8')).toContain(note)
      }
    },
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given resume with token configuration',
    'when the requested run is missing',
    'it should name the resolved absolute store and exit one',
  ].join(', '),
  () => {
    // given
    using fixture = tokenRepo()

    // when
    const child = fixture.invoke('resume', ['bbbb2222'])
    const output = child.stdout.toString()

    // then
    expect(child.exitCode).toBe(1)
    expect(output).toContain(`no run bbbb2222 in ${fixture.dbPath}`)
    expect(output).not.toContain('{primary_worktree}')
  },
)

for (const argv of [[], ['--unknown'], ['run', '--file']]) {
  test(
    [
      'given invalid resume arguments',
      `when main receives ${JSON.stringify(argv)}`,
      'it should refuse with usage before reading configuration',
    ].join(', '),
    async () => {
      // given
      silenceTerminal()
      try {
        // when
        const actual = await main(argv)
        // then
        expect(actual).toBe(2)
        expect(captured.warned.join('\n')).toContain('usage: crust resume')
      } finally {
        restoreTerminal()
      }
    },
  )
}

for (const mode of [
  'attached',
  'detached',
  'missing',
  'unrecorded',
  'legacy',
] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given an isolated recorded run',
      `when main resumes ${mode}`,
      'it should preserve its invocation or report the missing prerequisite',
    ].join(', '),
    async () => {
      // given
      using fixture = tokenRepo()
      const patch = {
        CRUST_CONFIG: fixture.configPath,
        CRUST_DB: fixture.dbPath,
        CRUST_DATA_DIR: fixture.dataDir,
        CRUST_MACHINE_CONFIG: join(fixture.root, 'machine'),
      }
      const previous = Object.fromEntries(
        Object.keys(patch).map((key) => [key, process.env[key]]),
      )
      const cwd = process.cwd()
      // biome-ignore lint/plugin/no-object-mutation: the test owns these environment inputs until finally restores them
      Object.assign(process.env, patch)
      process.chdir(fixture.root)
      silenceTerminal()
      try {
        if (mode === 'legacy')
          writeFileSync(
            join(fixture.sessionDir, 'invocation.json'),
            JSON.stringify({
              argv: ['bun', '/x/runtime/commands/run.ts', 'two word prompt'],
              cwd: fixture.root,
            }),
          )
        if (mode === 'unrecorded')
          rmSync(join(fixture.sessionDir, 'invocation.json'))
        // when
        const actual = await main([
          mode === 'missing' ? 'missing' : fixture.runId,
          ...(mode === 'attached' ? ['--', 'Proceed.'] : []),
          ...(mode === 'detached' ? ['--detach'] : []),
        ])
        // then
        expect(actual).toBe(
          ['missing', 'unrecorded', 'legacy'].includes(mode) ? 1 : 0,
        )
        expect(captured.said.join('\n')).toContain(
          mode === 'missing'
            ? 'no run missing'
            : mode === 'legacy'
              ? 'earlier version'
              : mode === 'unrecorded'
                ? 'no invocation.json'
                : 'resumed:',
        )
        if (mode === 'attached')
          expect(
            readFileSync(
              join(fixture.sessionDir, 'context_handoff/steering.md'),
              'utf8',
            ),
          ).toContain('Proceed.')
        if (mode === 'detached') {
          for (
            let retry = 0;
            retry < 100 && !existsSync(join(fixture.root, 'resumed.json'));
            retry += 1
          )
            await Bun.sleep(10)
          expect(existsSync(join(fixture.root, 'resumed.json'))).toBe(true)
        }
      } finally {
        restoreTerminal()
        process.chdir(cwd)
        for (const [key, value] of Object.entries(previous)) {
          if (value === undefined) delete process.env[key]
          else {
            // biome-ignore lint/plugin: restore the external environment owned by this fixture
            process.env[key] = value
          }
        }
      }
    },
  )
}

test(
  [
    'given a note whose value is a flag spelling',
    'when resuming through typed arguments',
    'it should retain that value and remain attached',
  ].join(', '),
  async () => {
    // given
    using f = tokenRepo({ separateData: true })
    let attachment: unknown
    const definition = resumeCommand({
      engineer: () => 'person',
      resume: (_dir, mode) => {
        attachment = mode
        return {
          started: true,
          command: 'fixture',
          reason: '',
          finished: Promise.resolve(0),
        }
      },
    })
    // when
    const result = await runDefinition(definition, {
      env: {
        CRUST_CONFIG: f.configPath,
        CRUST_DB: f.dbPath,
        CRUST_DATA_DIR: f.dataDir,
      },
      cwd: f.root,
      repositoryRoot: f.root,
    })([f.runId, '--', '--detach'])
    // then
    expect(result.code).toBe(0)
    expect(attachment).toBe('attached')
    expect(
      readFileSync(join(f.sessionDir, 'context_handoff/steering.md'), 'utf8'),
    ).toContain('--detach')
  },
)
