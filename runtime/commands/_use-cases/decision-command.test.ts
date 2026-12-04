import { expect, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENGINEER_ACTION_FILENAME } from '../../../lib/engineer-actions'
import { createTracer } from '../../domains/trace'
import { EXIT } from '../../lib/contracts'
import { SKIP_INTEGRATION } from '../../testing/integration'
import { runDefinition } from '../../testing/run-command'
import { tokenRepo } from '../../testing/token-repo'
import { defineArgs } from '../_args/arg-specs'
import { reportUsage } from '../_args/command'
import { parseArgs } from '../_args/parse-args'
import { renderUsage } from '../_args/render-usage'
import { decisionCommand } from './decision-command'

for (const verb of ['approve', 'reject', 'answer'] as const)
  for (const argv of [
    [],
    ['abc', '-x'],
    ['-x', 'abc'],
    ['-', 'abc'],
    ['abc', '--note'],
    ['abc', '--zz-not-a-flag'],
  ])
    test(
      [
        `given ${verb} ${JSON.stringify(argv)}`,
        'when parsed',
        'it should refuse invalid input before recording a decision',
      ].join(', '),
      async () => {
        // given
        const command = decisionCommand(verb)({
          resume: () => {
            throw new Error('must not resume')
          },
        })
        // when
        const result = await runDefinition(command)(argv)
        // then
        expect(result.code).toBe(2)
        expect(result.warned).toHaveLength(3)
      },
    )
for (const verb of ['approve', 'reject', 'answer'] as const)
  test(
    [
      `given a waiting run and ${verb}`,
      'when its command executes',
      'it should record the accepted decision and return the injected resume status',
    ].join(', '),
    async () => {
      // given
      using f = tokenRepo({ separateData: true })
      const tracer = createTracer(f.dbPath, join(f.sessionDir, 'events.jsonl'))
      tracer.sessionWaiting(f.runId)
      tracer.close()
      const file = join(f.root, 'answer.md')
      writeFileSync(file, 'the answer')
      const command = decisionCommand(verb)({
        resume: () => ({
          started: true,
          command: 'fixture',
          reason: '',
          finished: Promise.resolve(7),
        }),
      })
      // when
      const result = await runDefinition(command, {
        env: {
          CRUST_CONFIG: f.configPath,
          CRUST_DATA_DIR: f.dataDir,
          CRUST_DB: f.dbPath,
        },
        cwd: f.root,
        repositoryRoot: f.root,
      })([
        f.runId,
        '--db',
        f.dbPath,
        '--config',
        f.configPath,
        '--note',
        'correction',
        '--file',
        file,
        '--detach',
      ])
      // then
      expect(result.code).toBe(7)
      expect(
        readFileSync(
          join(f.sessionDir, 'context_handoff/decision-answer.md'),
          'utf8',
        ),
      ).toContain(
        verb === 'approve'
          ? 'Approved'
          : verb === 'reject'
            ? 'correction'
            : 'the answer',
      )
    },
  )
test(
  [
    'given a waiting rejection without text',
    'when recording it',
    'it should surface the engine refusal as usage',
  ].join(', '),
  async () => {
    // given
    using f = tokenRepo({ separateData: true })
    const tracer = createTracer(f.dbPath, join(f.sessionDir, 'events.jsonl'))
    tracer.sessionWaiting(f.runId)
    tracer.close()
    const command = decisionCommand('reject')({
      resume: () => {
        throw new Error('must not resume')
      },
    })
    // when
    const result = await runDefinition(command, {
      env: {},
      cwd: f.root,
      repositoryRoot: f.root,
    })([f.runId, '--db', f.dbPath, '--config', f.configPath])
    // then
    expect(result.code).toBe(2)
    expect(result.warned[0]).toContain('reject needs --note')
  },
)
for (const verb of ['approve', 'reject', 'answer', 'refused'] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given a ${verb === 'refused' ? 'finished' : 'waiting'} run`,
      `when deciding ${verb}`,
      'it should pass only an accepted action to the resumed process',
    ].join(', '),
    () => {
      // given
      using fixture = tokenRepo()
      const tracer = createTracer(
        fixture.dbPath,
        join(fixture.sessionDir, 'events.jsonl'),
      )
      if (verb !== 'refused') tracer.sessionWaiting(fixture.runId)
      tracer.close()
      const answer = join(fixture.root, 'answer.md')
      writeFileSync(answer, '  answer text\nsecond line  ')
      writeFileSync(
        join(fixture.root, 'resumed.ts'),
        `import { readFileSync, writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(fixture.root, 'pending.json'))}, readFileSync(${JSON.stringify(join(fixture.sessionDir, ENGINEER_ACTION_FILENAME))}));`,
      )
      // when
      const result = fixture.invoke(verb === 'refused' ? 'answer' : verb, [
        fixture.runId,
        ...(verb === 'reject'
          ? ['--note', ' correction ']
          : verb === 'answer' || verb === 'refused'
            ? ['--file', answer]
            : []),
      ])
      // then
      if (verb === 'refused') {
        expect(result.exitCode).toBe(EXIT.USAGE)
        expect(
          existsSync(join(fixture.sessionDir, ENGINEER_ACTION_FILENAME)),
        ).toBe(false)
      } else {
        expect(result.exitCode).toBe(0)
        expect(
          JSON.parse(readFileSync(join(fixture.root, 'pending.json'), 'utf8')),
        ).toMatchObject({
          action: verb,
          text:
            verb === 'approve'
              ? ''
              : verb === 'reject'
                ? 'correction'
                : 'answer text\nsecond line',
          activity: '',
          at: expect.any(String),
        })
      }
    },
  )
}

for (const [verb, argv, expected] of [
  ['approve', ['a1b2c3d4'], { runId: 'a1b2c3d4', detach: false }],
  [
    'reject',
    ['--note', 'fix the thing', 'a1b2c3d4'],
    { runId: 'a1b2c3d4', note: 'fix the thing', detach: false },
  ],
  [
    'answer',
    [
      'a1b2c3d4',
      '--note',
      'context',
      '--file',
      'answer.md',
      '--db',
      'trace.db',
      '--config',
      'other.toml',
      '--detach',
    ],
    {
      runId: 'a1b2c3d4',
      note: 'context',
      file: 'answer.md',
      db: 'trace.db',
      config: 'other.toml',
      detach: true,
    },
  ],
] as const)
  test(
    [
      `given the ${verb} argument case ${JSON.stringify(argv)}`,
      'when parsed through that definition',
      'it should preserve the supplied fields',
    ].join(', '),
    () => {
      // given
      const command = decisionCommand(verb)({
        resume: () => {
          throw new Error('must not resume')
        },
      })
      // when
      const actual = parseArgs(defineArgs(command.args.spec))(argv)
      // then
      expect(command.name).toBe(verb)
      expect(actual.status === 'ok' && actual.data).toMatchObject(expected)
    },
  )

test(
  [
    'given every original decision flag',
    'when parsed through the reject definition',
    'it should preserve the same fields without reading either path',
  ].join(', '),
  () => {
    // given
    const command = decisionCommand('reject')({
      resume: () => {
        throw new Error('must not resume')
      },
    })
    // when
    const actual = parseArgs(defineArgs(command.args.spec))([
      'fbf49583',
      '--note',
      'wrong approach',
      '--file',
      'answer.md',
      '--db',
      '/tmp/crust.db',
      '--config',
      '/tmp/pi-crust.toml',
      '--detach',
    ])
    // then
    expect(actual).toEqual({
      status: 'ok',
      data: {
        runId: 'fbf49583',
        note: 'wrong approach',
        file: 'answer.md',
        db: '/tmp/crust.db',
        config: '/tmp/pi-crust.toml',
        detach: true,
      },
    })
  },
)

test(
  [
    'given a decision usage refusal',
    'when its argument error is reported',
    'it should retain the reason and generated command usage',
  ].join(', '),
  () => {
    // given
    const command = decisionCommand('approve')({
      resume: () => {
        throw new Error('must not resume')
      },
    })
    let warned: readonly string[] = []
    // when
    const code = reportUsage(
      {
        warn: (line) => {
          warned = [...warned, line]
        },
      },
      command,
    )(['an run-id is required'])
    // then
    expect(code).toBe(2)
    expect(warned).toEqual([
      'crust approve: an run-id is required',
      renderUsage(command),
      'Run `crust help approve` for every argument.',
    ])
  },
)
