import { expect, test } from 'bun:test'
import { runDefinition } from '../../testing/run-command'
import { tokenRepo } from '../../testing/token-repo'
import { defineArgs } from '../_args/arg-specs'
import { parseArgs } from '../_args/parse-args'
import { steerCommand } from './index'

for (const argv of [
  [],
  ['--branch'],
  ['--overwrite'],
  ['--branch', '--overwrite'],
  ['--branch', '--seeding', 'fresh'],
  ['--seeding'],
  ['--seeding', '--branch'],
])
  test(
    [
      `given steer options ${JSON.stringify(argv)}`,
      'when parsed as typed arguments',
      'it should apply the common flag rules',
    ].join(', '),
    async () => {
      // given
      using f = tokenRepo()
      const command = steerCommand({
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
          CRUST_DB: f.dbPath,
          CRUST_DATA_DIR: f.dataDir,
        },
        cwd: f.root,
        repositoryRoot: f.root,
      })([f.runId, 'build', 'instruction', ...argv])
      // then
      expect(result.code).toBe(
        (argv.includes('--seeding') && argv.at(-1) === '--seeding') ||
          argv.length === 0 ||
          (argv.includes('--overwrite') && argv.includes('--branch')) ||
          argv[0] === '--seeding'
          ? 2
          : 7,
      )
    },
  )
test(
  [
    'given a branch id and unknown seeding value',
    'when parsed',
    'it should retain the values for the handler policy',
  ].join(', '),
  () => {
    // given
    const command = steerCommand({
      resume: () => {
        throw new Error('must not resume')
      },
    })
    // when
    const actual = parseArgs(defineArgs(command.args.spec))([
      'id',
      'build',
      'words',
      '--branch',
      '--branch-id',
      'branch',
      '--seeding',
      'other',
    ])
    // then
    expect(actual.status === 'ok' && actual.data).toMatchObject({
      instruction: 'words',
      branchId: 'branch',
      seeding: 'other',
    })
  },
)
