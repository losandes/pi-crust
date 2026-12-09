import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import {
  recordedRunDirectories,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import {
  errorMessage,
  fail,
  safeParseSettlement,
  succeed,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { loadConfigWithNotes } from '../../domains/config'
import {
  classifyImportSource,
  liveSessionStore,
  resolveSessionFile,
  sessionStoreDir,
  type TWorkReference,
} from '../../domains/imports'
import { plannedActivities } from '../../domains/planning'
import {
  importRecorded,
  type runWorkflow,
  type TWorkflowArgs,
} from '../../domains/runs'
import { readRunState } from '../../domains/trace'
import { resolveLookupPaths } from '../../domains/workspace'
import { EXIT } from '../../lib/contracts'
import type { TCommandPorts, TUsageError } from '../_args/command'
import type { TRunArgs } from '../_args/run-args'
import { resolveConfigPath } from './resolve-config-path'
import { resolveText } from './resolve-text'
export const NOTHING_TO_DO =
  'a request or an import is required — give the request as text or with --file <path>, or name earlier work with --import <source>'
export const ONE_RUN_ONLY = (first: string, second: string): string =>
  `--import names two earlier runs, ${first} and ${second} — a run continues from one earlier run`
export const ONE_CONVERSATION_ONLY = (first: string, second: string): string =>
  `--import names two pi conversations, ${first} and ${second} — a run can branch from only one conversation`
export const runRequest =
  (ports: Readonly<Pick<TCommandPorts, 'env' | 'repositoryRoot'>>) =>
  (args: Readonly<TRunArgs>): TSettlement<TWorkflowArgs, TUsageError> => {
    const usage = (message: string): TSettlement<never, TUsageError> =>
      fail({ kind: 'usage', messages: [message] })
    const text = resolveText({ read: (path) => readFileSync(path, 'utf8') })({
      text: args.prompt,
      file: args.file,
    })
    if (text.status === 'error') return text
    const config = resolveConfigPath(ports)(args.config)
    const runExists = (id: string): boolean =>
      args.resume ||
      readRunState(
        resolveLookupPaths(
          loadConfigWithNotes(config).config,
          ports.repositoryRoot ?? process.cwd(),
          ports.env,
        ).db,
        id,
      ) !== undefined
    const recorded = () =>
      args.resume &&
      importRecorded({
        readState: (id) =>
          readRunState(
            resolveLookupPaths(
              loadConfigWithNotes(config, ports.env).config,
              ports.repositoryRoot ?? process.cwd(),
              ports.env,
            ).db,
            id,
          ),
      })({ runId: args.runId, resume: args.resume })
    const resolveSession = resolveSessionFile({
      ...liveSessionStore,
      store: sessionStoreDir(ports.env, homedir()),
      cwd: ports.repositoryRoot ?? process.cwd(),
      runs: () => {
        const paths = resolveLookupPaths(
          loadConfigWithNotes(config, ports.env).config,
          ports.repositoryRoot ?? process.cwd(),
          ports.env,
        )
        const store = {
          dbPath: paths.db,
          sessionsDir: sessionsDirIn(paths.dataDir),
        }
        return {
          db: store.dbPath,
          sessionsDir: store.sessionsDir,
          directories: recordedRunDirectories(store)(),
        }
      },
    })
    const classified = args.imports.map(
      classifyImportSource({
        runExists,
        sessionFile: (name) =>
          recorded() ? succeed('') : resolveSession(name),
      }),
    )
    const invalid = classified.find((item) => item.status === 'error')
    if (invalid?.status === 'error') return usage(invalid.error.message)
    const imports = classified.flatMap((item): readonly TWorkReference[] =>
      item.status === 'ok' ? [item.data] : [],
    )
    const runs = [
      ...new Set(
        imports.flatMap((item) => (item.kind === 'run' ? [item.runId] : [])),
      ),
    ]
    if (runs.length > 1)
      return usage(ONE_RUN_ONLY(runs[0] ?? '', runs[1] ?? ''))
    const conversations = imports.filter((item) => item.kind === 'pi-session')
    const first = conversations[0]
    const second = conversations.find((item) => item.path !== first?.path)
    if (first !== undefined && second !== undefined && !recorded())
      return usage(ONE_CONVERSATION_ONLY(first.written, second.written))
    if (text.data === '' && imports.length === 0) return usage(NOTHING_TO_DO)
    return succeed({
      imports,
      prompt: text.data,
      config,
      runId: args.runId,
      base: args.scope ?? args.base,
      resume: args.resume,
      activities: args.activities,
      lifecycle: args.lifecycle,
      models: args.models,
      commit: args.commit,
      stream: args.stream,
      trustLevel: args.trustLevel,
      handoff: args.handoff,
      name: args.name,
    })
  }
export const runPlanned =
  (
    deps: Readonly<{
      runWorkflow: typeof runWorkflow
      warn: (line: string) => void
    }>,
  ) =>
  (request: TWorkflowArgs): Promise<number> => {
    const planned = safeParseSettlement(() =>
      plannedActivities(request, loadConfigWithNotes(request.config).config),
    )
    if (planned.status === 'error') {
      deps.warn(errorMessage(planned.error))
      return Promise.resolve(EXIT.USAGE)
    }
    return deps.runWorkflow(request, planned.data)
  }
