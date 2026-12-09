import { z } from 'zod'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { dbArg } from '../_args/shared-args'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'

/**
 * pi-crust Prune — forget old runs, on disk and in the trace together.
 *
 * Usage:
 *     crust prune 14d                 # say what WOULD go
 *     crust prune 14d --yes           # actually delete it
 *
 * Dry by default. Deleting a run is unrecoverable, and a command whose first
 * use is destructive is one somebody will run before reading it.
 *
 * Rows and directories go TOGETHER. Deleting one without the other leaves a
 * trace that references transcripts that are gone, or gigabytes of
 * transcripts no index can find — and the second is how a data directory ends
 * up being deleted wholesale, taking the run somebody needed with it.
 *
 * Exit codes: 0 done (or nothing to do), 2 usage.
 */

import { rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import {
  forgetRunDirectory,
  resolveRunDirectory,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import { openDatabase } from '@polyn/pi-crust-core/sqlite'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { loadConfig } from '../../domains/config/index'
import {
  parseAge,
  pruneVerdict,
  type TPrunable,
  workspacesIn,
} from '../../domains/trace/index'
import { resolveDataPaths } from '../../domains/workspace/index'
import { DEFAULT_DB, EXIT } from '../../lib/contracts/index'
import { dbPathFromEnv, fileExists } from '../../lib/system/index'
import { box, paint, writeLine } from '../../lib/terminal/index'

/** Every table that keys on a run, in an order no foreign key objects to. */
const RUN_TABLES = [
  'events',
  'gate_results',
  'envelopes',
  'agent_sessions',
  'processes',
  'activity_runs',
  'sessions',
] as const

const command = defineCommand({
  ...({
    name: 'prune',
    group: 'housekeeping',
    summary: 'forget runs older than N days, on disk and in the trace together',
    examples: ['crust prune 14d', 'crust prune 14d --yes'],
    env: [],
    repository: true,
  } as const),
  args: defineArgs({
    age: {
      kind: 'positional',
      usage: '<14d|36h>',
      description: 'forget runs older than this age',
      schema: z
        .string()
        .refine(
          (value) => parseAge(value) !== undefined,
          '--older-than is required, as 14d or 36h',
        ),
    },
    yes: {
      kind: 'switch',
      flag: '--yes',
      usage: '--yes',
      description: 'actually delete; dry by default',
      schema: z.boolean().default(false),
    },
    db: dbArg,
    tree: {
      kind: 'value',
      flag: '--tree',
      usage: '--tree <path>',
      description:
        'restrict pruning to runs whose workspace_root matches exactly; omitted, the whole store is pruned',
      schema: z.string().optional(),
    },
  }),
  handler: (ports) => (args) =>
    Promise.resolve(
      (() => {
        const age = parseAge(args.age)
        if (age === undefined) return 2
        const dbPath =
          args.db ??
          dbPathFromEnv(ports.env) ??
          (() => {
            const cfg = safeParseSettlement(() =>
              loadConfig(resolveConfigPath(ports)(undefined)),
            )
            return cfg.status === 'ok'
              ? resolveDataPaths(cfg.data, ports.cwd, ports.env).db
              : DEFAULT_DB
          })()
        if (!fileExists(dbPath)) {
          writeLine(`no trace database at ${dbPath} — nothing to prune`)
          return EXIT.SUCCESS
        }
        const treeFilter = args.tree

        const db = openDatabase(dbPath)
        db.run('PRAGMA busy_timeout=5000')
        // The sessions directory is a sibling of the database (1.8.3): a pooled
        // store relocated with the config's data_dir is followed with no change
        // here, because this derives it from the db path rather than assuming
        // `.pi-crust/data`.
        const store = { dbPath, sessionsDir: sessionsDirIn(dirname(dbPath)) }
        const everyRun = db
          .query(
            'SELECT run_id, status, started_at, workspace_root FROM sessions',
          )
          .all() as (TPrunable & Readonly<{ workspace_root: string | null }>)[]

        // Say how many working trees this store holds, and name them, before
        // anything is deleted (1.8.1) — a pooled store can hold runs from several
        // trees nobody deleting runs today would expect to find there.
        const trees = workspacesIn(everyRun)
        writeLine(
          paint(
            `${dbPath} holds ${trees.length} working tree(s): ${trees.join(', ') || '(none recorded)'}`,
            'dim',
          ),
        )

        const runs =
          treeFilter === undefined
            ? everyRun
            : everyRun.filter((run) => run.workspace_root === treeFilter)
        const verdict = pruneVerdict(runs, age, Date.now())

        if (verdict.doomed.length === 0) {
          writeLine(`nothing older than ${args.age} to prune`)
          db.close()
          return EXIT.SUCCESS
        }

        if (!args.yes) {
          writeLine(
            box(
              'would prune',
              [
                `${paint(String(verdict.doomed.length), 'bold')} run(s): ${verdict.doomed.join(', ')}`,
                '',
                ...verdict.spared.map((kept) =>
                  paint(`keeping ${kept.run_id} — ${kept.because}`, 'dim'),
                ),
                '',
                paint('add --yes to delete them', 'bold'),
              ],
              'yellow',
            ),
          )
          db.close()
          return EXIT.SUCCESS
        }

        for (const runId of verdict.doomed) {
          // The directory first: a row with no transcript is a worse state to be
          // interrupted in than a transcript with no row, because the row is what
          // tells a reader the transcript should exist.
          rmSync(resolveRunDirectory(store)(runId), {
            recursive: true,
            force: true,
          })
          forgetRunDirectory(store)(runId)
          for (const table of RUN_TABLES) {
            db.run(`DELETE FROM ${table} WHERE run_id = ?`, [runId])
          }
        }
        // Check logs for a working tree this prune just emptied MAY go too (1.8.4):
        // they describe uncommitted state that is gone. Only when a --tree filter
        // named the tree being pruned — an unfiltered prune has no single tree to
        // single out, and deletes nothing here that 1.8.3 did not already cover.
        if (treeFilter !== undefined) {
          const checksDir = join(dbPath, '..', 'checks', basename(treeFilter))
          rmSync(checksDir, { recursive: true, force: true })
        }
        // Reclaim the pages, or the file keeps the space a pruned run used.
        db.run('VACUUM')
        db.close()

        writeLine(
          box(
            'pruned',
            [
              `${paint(String(verdict.doomed.length), 'bold')} run(s) removed from ${dbPath}`,
              paint('and their session directories', 'dim'),
            ],
            'green',
          ),
        )
        return EXIT.SUCCESS
      })(),
    ),
})
export default command
