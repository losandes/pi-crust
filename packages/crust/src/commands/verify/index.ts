import { z } from 'zod'
import { defineArgs } from '../_args/arg-specs'
import { defineCommand } from '../_args/command'
import { configArg } from '../_args/shared-args'
import { resolveConfigPath } from '../_use-cases/resolve-config-path'

/** Evaluate change tasks without starting a run, agent or trace. */

import { basename, join, relative, resolve } from 'node:path'
import { errorMessage, settleAsync } from '@polyn/pi-crust-core/typedefs'
import { loadConfig } from '../../domains/config/index'
import {
  liveTaskPorts,
  NO_TASKS_DECLARED,
  runChangeTasks,
  taskArtifactName,
  taskResultNote,
} from '../../domains/tasks/index'
import {
  diffFiles,
  filesUnder,
  headAt,
  repoRoot,
  requireSelected,
  resolveBaseBranch,
  resolveDataPaths,
  rev,
  selectRange,
  snapshotTree,
  untrackedFiles,
  vcsRoot,
} from '../../domains/workspace/index'
import type { TPiCrustConfig } from '../../lib/contracts/index'
import { EXIT, isRange } from '../../lib/contracts/index'
import { ensureDir } from '../../lib/system/index'
import { paint, writeLine } from '../../lib/terminal/index'

const workingChange = (
  cfg: Readonly<Pick<TPiCrustConfig, 'terminal'>>,
  scope: string,
) => {
  const workspaceRoot = repoRoot()
  const root = vcsRoot(workspaceRoot)
  const fromRoot = (source: string) => (path: string) =>
    relative(root, resolve(source, path))
  const fromWorkspace = fromRoot(workspaceRoot)
  const fromVcs = fromRoot(root)
  const fromCwd = fromRoot(process.cwd())
  const head = headAt(root)
  if (scope === '') {
    const paths = Object.keys(
      snapshotTree({ workspaceRoot, vcsRoot: root }),
    ).map(fromWorkspace)
    return {
      workspaceRoot,
      root,
      baseRef: head,
      paths: head === '' ? [...paths, ...filesUnder(':/').map(fromCwd)] : paths,
    }
  }
  const selection = selectRange(resolveBaseBranch(cfg, ''))(scope)
  const selected = requireSelected(selection)
  const paths = isRange(scope)
    ? selected.map(fromVcs)
    : selection.from === ''
      ? selected.map(fromCwd)
      : [
          ...diffFiles(selection.from).map(fromVcs),
          ...untrackedFiles().map(fromWorkspace),
        ]
  return {
    workspaceRoot,
    root,
    paths,
    baseRef: selection.from === '' ? head : rev(`${selection.from}^{commit}`),
  }
}

const command = defineCommand({
  ...({
    name: 'verify',
    group: 'running work',
    summary: 'run the change tasks over what you changed',
    examples: ['crust verify', 'crust verify --scope apps/gateway'],
    env: [],
    repository: true,
  } as const),
  args: defineArgs({
    scope: {
      kind: 'value',
      flag: '--scope',
      usage: '--scope <ref|range|path|glob>',
      description:
        'what to check (--base is the older name); omitted runs against changed and untracked files',
      schema: z.string().optional(),
    },
    base: {
      kind: 'value',
      flag: '--base',
      usage: '--base <ref|range|path|glob>',
      description: 'the older name of --scope',
      schema: z.string().optional(),
    },
    config: configArg,
  }),
  handler: (ports) => async (args) => {
    const configPath = resolveConfigPath(ports)(args.config)
    const scope = args.scope ?? args.base ?? ''
    const settled = await settleAsync(async () => {
      const cfg = loadConfig(configPath)
      const { workspaceRoot, root, baseRef, paths } = workingChange(cfg, scope)
      const { dataDir } = resolveDataPaths(cfg, workspaceRoot)
      const instance = 'working tree'
      const outcome = await runChangeTasks(liveTaskPorts)({
        cfg,
        root,
        baseRef,
        contributions: [{ instance, activity: undefined, paths }],
        artifactFor: (task) =>
          join(
            ensureDir(join(dataDir, 'checks', basename(workspaceRoot))),
            taskArtifactName(task),
          ),
        onCommandStart: ({ task, command }) =>
          writeLine(paint(`task ${task}: ${command}`, 'dim')),
        onCommandEnd: ({ task, result }) =>
          writeLine(
            paint(
              `task ${task}: ${result.passed ? 'passed' : 'failed'} (exit ${result.returncode}, ${result.durationSeconds.toFixed(3)}s)`,
              'dim',
            ),
          ),
      })
      if (outcome.declared === 0) writeLine(paint(NO_TASKS_DECLARED, 'yellow'))
      if (outcome.existing[instance] === 0)
        writeLine(paint('nothing changed — no tasks apply', 'dim'))
      const failed = outcome.results.filter(({ passed }) => !passed)
      for (const task of failed)
        writeLine(paint(`task ${task.name}: ${taskResultNote(task)}`, 'red'))
      if (outcome.results.length > 0) {
        writeLine(
          failed.length === 0
            ? paint(`all ${outcome.results.length} task(s) passed`, 'green')
            : paint(
                `${failed.length} of ${outcome.results.length} task(s) failed`,
                'red',
              ),
        )
      }
      const unmatched = outcome.unmatched[instance]?.length ?? 0
      if (unmatched > 0)
        writeLine(
          paint(`${unmatched} path(s) changed that no task matched`, 'yellow'),
        )
      return failed.length === 0 ? EXIT.SUCCESS : EXIT.FAILED
    })
    if (settled.status === 'error') {
      ports.warn(errorMessage(settled.error))
      return EXIT.FAILED
    }
    return settled.data
  },
})
export default command
