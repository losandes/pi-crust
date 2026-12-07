import { expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  activityConfigSchema,
  activityRunParams,
  crustConfigSchema,
} from '../../../../lib/contracts'
import {
  restoreTerminal,
  silenceTerminal,
} from '../../../../testing/terminal-capture'
import { listSupersedingHandoffs } from '../../../activities'
import { handoffDocument } from '../../../policy'
import { createTracer, resolveHandoffWrites } from '../../../trace'
import { createRun } from './create-run'
import { runActivityRun } from './run-activity-run'

const RUN_ID = 'handoff001'
const aRun = () => {
  const root = mkdtempSync(join(tmpdir(), 'crust-recorded-handoffs-'))
  const data = join(root, 'data')
  const previous = process.env.CRUST_DATA_DIR
  using _environment = {
    [Symbol.dispose]: () => {
      if (previous === undefined) delete process.env.CRUST_DATA_DIR
      // biome-ignore lint/plugin/no-object-mutation: restoring the environment boundary used by createRun
      else process.env.CRUST_DATA_DIR = previous
    },
  }
  // biome-ignore lint/plugin/no-object-mutation: isolating createRun from real session data
  process.env.CRUST_DATA_DIR = data
  const dbPath = join(root, 'trace.db')
  const tracer = createTracer(dbPath, join(data, 'events.jsonl'))
  tracer.sessionStart(RUN_ID, 'tester', 'handoff writes')
  const cfg = crustConfigSchema.parse({
    defaults: { data_dir: data },
    agents: [],
  })
  const run = createRun({
    workspaceRoot: root,
    cfg,
    runId: RUN_ID,
    tracer,
    engineer: 'tester',
  })
  silenceTerminal()
  return {
    run,
    dbPath,
    path: join(run.contextHandoffDir, 'identify.md'),
    [Symbol.dispose]: () => {
      tracer.close()
      rmSync(root, { recursive: true, force: true })
      restoreTerminal()
    },
  }
}

for (const recreate of [false, true]) {
  test(
    [
      `given ${recreate ? 'a creator rewrites a file another Activity recreated' : 'the chain identify triage-feedback identify'}`,
      'when the real engine records shared handoff writes',
      'it should retain identify text and its standing provenance',
    ].join(', '),
    async () => {
      // given
      using fixture = aRun()
      const { run, path, dbPath } = fixture
      const execute = (name: string, owner: string, body: () => void) =>
        runActivityRun(run)(
          activityRunParams({
            name,
            kind: 'agent',
            owner,
            description: 'Exercise shared document provenance',
          }),
          body,
        )
      const record = (
        seq: string,
        name: string,
        owner: string,
        written: readonly string[],
        undone: readonly string[] = [],
      ) => ({
        activityRunId: `${RUN_ID}_${seq}_${name}`,
        run: name,
        kind: 'agent',
        owner,
        written,
        undone,
      })
      // when
      await execute('identify', 'identify', () => writeFileSync(path, 'first'))
      if (recreate) await execute('identify_2', 'identify', () => rmSync(path))
      await execute('triage-feedback', 'triage-feedback', () => {
        if (!recreate) chmodSync(path, 0o644)
        writeFileSync(path, 'second')
      })
      await execute(recreate ? 'identify_3' : 'identify_2', 'identify', () =>
        writeFileSync(path, 'third'),
      )
      // then
      expect(readFileSync(path, 'utf8')).toBe('third')
      expect(resolveHandoffWrites(dbPath)(run.runId)).toEqual({
        status: 'ok',
        data: recreate
          ? [
              record('01', 'identify', 'identify', ['identify.md']),
              record('03', 'triage-feedback', 'triage-feedback', [
                'identify.md',
              ]),
              record('04', 'identify_3', 'identify', ['identify.md']),
            ]
          : [
              record('01', 'identify', 'identify', ['identify.md']),
              record('02', 'triage-feedback', 'triage-feedback', [
                'identify.md',
              ]),
              record(
                '02',
                'triage-feedback',
                'triage-feedback',
                [],
                ['identify.md'],
              ),
              record('03', 'identify_2', 'identify', ['identify.md']),
            ],
      })
      const recorded = resolveHandoffWrites(dbPath)(run.runId)
      expect(
        listSupersedingHandoffs({ exists: existsSync })({
          activities: ['identify', 'triage-feedback'].map((name) =>
            activityConfigSchema.parse({
              name,
              prompts: '.',
              writes: ['{handoff}/identify.md'],
            }),
          ),
          planners: [],
          recorded: recorded.status === 'ok' ? recorded.data : [],
          history: [],
          except: 'gh-issue',
          repoRoot: run.repoRoot,
          handoffDir: run.contextHandoffDir,
        }),
      ).toBe(
        `- identify: ${handoffDocument(['{handoff}/identify.md'], run.repoRoot, run.contextHandoffDir)}`,
      )
    },
  )
}
