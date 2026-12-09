/**
 * Everything this server can CHANGE, and the one gate in front of all of it.
 *
 * Reads are harmless: a trace is a record of what already happened. Writes are
 * not — they steer a running agent, answer a gate on your behalf, and start
 * runs that spend money. So they live in one file with one guard, rather than
 * being sprinkled through the route table where the next one added quietly
 * misses the check.
 *
 * ## Why the token is unconditional
 *
 * It would be convenient to skip it for localhost. It would also be wrong:
 * "the connection came from 127.0.0.1" is not an identity. Any page in any
 * browser on this machine can POST to localhost, and anything that can make
 * the server fetch a URL makes the loopback check meaningless. The cost of
 * being right is one header.
 *
 * Fail CLOSED: with no `CRUST_TOKEN` set, every write is refused. A server
 * that silently allowed writes because nobody configured a secret is the
 * failure this is here to prevent.
 */

import { spawn } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { repositoryPathAt } from '@polyn/pi-crust-core/repository-path'
import {
  claimRunDirectory,
  resolveRunDirectory,
  runIdTaken,
  sessionsDirIn,
} from '@polyn/pi-crust-core/run-directories'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import type { ApiError } from '../shared/types.ts'

export const TOKEN_HEADER = 'x-crust-token'

/** A run id is a path segment on disk; anything else is an attack or a typo. */
export const isSafeSegment = (value: string): boolean =>
  /^[A-Za-z0-9_-]+$/.test(value) && value.length <= 64

const json = (data: unknown, status: number): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })

/**
 * Compare without leaking the answer in how long it took.
 *
 * Overkill for a local dashboard, and cheap enough that arguing about it costs
 * more than doing it.
 */
const sameSecret = (given: string, expected: string): boolean => {
  if (given.length !== expected.length) return false
  let diff = 0
  for (let index = 0; index < given.length; index += 1) {
    diff |= given.charCodeAt(index) ^ expected.charCodeAt(index)
  }
  return diff === 0
}

/** Undefined when the caller may write; a Response saying why when they may not. */
export const refuseUnlessAuthorised = (
  req: Readonly<Request>,
): Response | undefined => {
  const expected = (process.env.CRUST_TOKEN ?? '').trim()
  if (expected === '') {
    return json(
      {
        error:
          'writes are disabled: set CRUST_TOKEN on the server and send it as ' +
          `the ${TOKEN_HEADER} header`,
      } satisfies ApiError,
      503,
    )
  }
  const given = (req.headers.get(TOKEN_HEADER) ?? '').trim()
  return sameSecret(given, expected)
    ? undefined
    : json({ error: 'unauthorised' } satisfies ApiError, 401)
}

export const sessionDir = (dbPath: string, runId: string): string =>
  resolveRunDirectory({ dbPath, sessionsDir: sessionsDirIn(dirname(dbPath)) })(
    runId,
  )

/** The server locates its own package unless an explicit override is given. */
export const PROGRAM_EXTENSION = extname(import.meta.filename)
export const PROGRAM_DIR = PROGRAM_EXTENSION === '.ts' ? 'src' : 'runtime'
/** The CLI's program directory, from this server's own directory. */
export const ownRuntimeFor = (serverDir: string, extension: string): string =>
  extension === '.ts'
    ? resolve(serverDir, '..', '..', 'crust', 'src')
    : resolve(serverDir, '..', '..', '..', 'runtime')
export const OWN_RUNTIME = ownRuntimeFor(import.meta.dirname, PROGRAM_EXTENSION)

export const crustRuntime = (
  env: Readonly<Record<string, string | undefined>> = process.env,
  own: string = OWN_RUNTIME,
): string | undefined => {
  const configured = (env.CRUST_HOME ?? '').trim()
  const runtime = configured === '' ? own : join(configured, PROGRAM_DIR)
  return existsSync(join(runtime, `cli${PROGRAM_EXTENSION}`))
    ? runtime
    : undefined
}

/**
 * What to say when the runtime cannot be found, in the words the recipes use.
 *
 * Named here so run actions, consult and start-a-run all refuse identically: the
 * repair is the same one in every case, and three phrasings of it would read
 * as three different problems.
 */
export const NO_RUNTIME = `cannot find pi-crust: CRUST_HOME names a directory without ${PROGRAM_DIR}/cli${PROGRAM_EXTENSION}. Unset CRUST_HOME, or set it to a pi-crust CLI package directory, which is packages/crust in a checkout.`
export const NO_WORKING_TREE = (runId: string): string =>
  `cannot act on ${runId}: its working tree is not recorded or no longer exists`
const existingDirectory = (path: unknown): path is string =>
  typeof path === 'string' && existsSync(path) && statSync(path).isDirectory()

export const runWorkingTree = (
  workspaceRoot: string | undefined,
  sessionDirectory: string,
): string | undefined => {
  if (existingDirectory(workspaceRoot)) return workspaceRoot
  const invocation = safeParseSettlement(() => {
    const parsed = z
      .object({ cwd: z.string() })
      .safeParse(
        JSON.parse(
          readFileSync(join(sessionDirectory, 'invocation.json'), 'utf8'),
        ),
      )
    return parsed.success && existingDirectory(parsed.data.cwd)
      ? parsed.data.cwd
      : undefined
  })
  return invocation.status === 'ok' ? invocation.data : undefined
}

/**
 * Why a run that was started has no session row.
 *
 * A run can be REFUSED before it opens a session: a concurrent Stage whose
 * Activities declare overlapping `writes` is rejected at load, and so is an
 * unknown Activity name. The process exits 2 having written the reason to the
 * session's spawn log, and nothing in the trace records that it ever existed.
 *
 * Read from the log rather than inferred, because the reason is the whole
 * value: "refused" tells a reader nothing they cannot see from the absence.
 */
export const startupFailure = (
  dbPath: string,
  runId: string,
): string | undefined => {
  const logs = ['spawn.log', 'resume.log']
    .map((name) => join(sessionDir(dbPath, runId), name))
    .filter((path) => existsSync(path))
  const text = logs
    .map((path) => readFileSync(path, 'utf8').trim())
    .filter((contents) => contents !== '')
    .join('\n')

  return text === '' ? undefined : text.split('\n').slice(-12).join('\n')
}

export type TInboxKind = 'steer' | 'follow_up' | 'abort'

const KINDS: readonly string[] = ['steer', 'follow_up', 'abort']

export const isInboxKind = (value: unknown): value is TInboxKind =>
  typeof value === 'string' && KINDS.includes(value)

export const runCrust = (
  dbPath: string,
  cwd: string,
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env,
  spawnChild: typeof spawn = spawn,
): Promise<Readonly<{ ok: boolean; code: number; output: string }>> => {
  const runtime = crustRuntime(env)
  if (runtime === undefined)
    return Promise.resolve({ ok: false, code: -1, output: NO_RUNTIME })
  const spawned = safeParseSettlement(() =>
    spawnChild(
      process.execPath,
      [join(runtime, `cli${PROGRAM_EXTENSION}`), ...argv],
      {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...env, CRUST_DB: dbPath, CRUST_DATA_DIR: dirname(dbPath) },
      },
    ),
  )
  if (spawned.status === 'error')
    return Promise.resolve({
      ok: false,
      code: -1,
      output: spawned.error.message,
    })
  const child = spawned.data
  return new Promise((resolve) => {
    // Stream chunks arrive independently; this accumulator belongs only to this invocation.
    let output = ''
    const collect = (chunk: Buffer | string): void => {
      output += chunk.toString()
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.on('error', (error) =>
      resolve({ ok: false, code: -1, output: error.message }),
    )
    child.on('close', (code) =>
      resolve({ ok: code === 0, code: code ?? -1, output }),
    )
  })
}

/**
 * Put a question to a finished activity, or ask it to amend its own document.
 *
 * Detached, like resuming. A consult rejoins a conversation that may be a
 * hundred thousand tokens and takes a minute to answer, while an HTTP
 * handler has milliseconds. The answer is not returned here: the CLI records
 * it against the activityRun, and the UI is already polling events, so it arrives
 * the way everything else a run produces arrives.
 *
 * The run's own tree is the cwd, because a activity's question is usually about
 * the repository it was reasoning over.
 */
export const startConsult = (
  dbPath: string,
  cwd: string,
  runId: string,
  activity: string,
  mode: 'ask' | 'amend',
  question: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
  spawnChild: typeof spawn = spawn,
): Readonly<{
  started: boolean
  pid: number | undefined
  log: string
  reason?: string
}> => {
  const runtime = crustRuntime(env)
  if (runtime === undefined) {
    return { started: false, pid: undefined, log: '', reason: NO_RUNTIME }
  }
  const dir = sessionDir(dbPath, runId)
  mkdirSync(dir, { recursive: true })
  const log = join(dir, 'consult.log')
  const child = spawnChild(
    process.execPath,
    [join(runtime, `cli${PROGRAM_EXTENSION}`), mode, runId, activity, question],
    {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // The consult must read the SAME trace this server is serving, which
      // is not necessarily the one its cwd would resolve to.
      env: { ...env, CRUST_DB: dbPath, CRUST_DATA_DIR: dirname(dbPath) },
    },
  )
  child.stdout?.on('data', (chunk) => appendFileSync(log, chunk))
  child.stderr?.on('data', (chunk) => appendFileSync(log, chunk))
  child.unref()
  return { started: true, pid: child.pid, log, reason: '' }
}

/**
 * Start a Lifecycle, detached, and hand back the run id it will use.
 *
 * Through the Composer, naming the Lifecycle: there has been no file per
 * Lifecycle since the DAG landed, and there is no runtime in the stamp to
 * hold one if there were. The Composer reads the merged TOML lifecycle tables,
 * so a Lifecycle that repository or machine added is startable from here
 * with no change on this side.
 *
 * Detached and with its output to a file rather than to this process: a run
 * outlives the request that asked for it, and a server that held the pipe
 * would stall the run the moment nobody was reading. The id is generated here
 * so the response can say where to watch before the child has written a row.
 */
export const freshRunId = (
  dbPath: string,
  mint: () => string = () => Math.random().toString(16).slice(2, 10),
): string => {
  const candidate = mint()
  return runIdTaken({ dbPath, sessionsDir: sessionsDirIn(dirname(dbPath)) })(
    candidate,
  )
    ? freshRunId(dbPath, mint)
    : candidate
}

export const startRun = (
  dbPath: string,
  cwd: string,
  lifecycle: string,
  prompt: string,
  extraArgs: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env,
  spawnChild: typeof spawn = spawn,
  placeAt: (cwd: string) => readonly string[] = repositoryPathAt,
): Readonly<{
  run_id: string
  pid: number | undefined
  log: string
  reason?: string
}> => {
  const runtime = crustRuntime(env)
  if (runtime === undefined) {
    return { run_id: '', pid: undefined, log: '', reason: NO_RUNTIME }
  }
  const runId = freshRunId(dbPath)
  const claimed = claimRunDirectory({
    dbPath,
    sessionsDir: sessionsDirIn(dirname(dbPath)),
  })(runId, placeAt(cwd))
  if (claimed.status === 'error')
    return {
      run_id: '',
      pid: undefined,
      log: '',
      reason: claimed.error.message,
    }
  const logDir = claimed.data
  mkdirSync(logDir, { recursive: true })
  const log = join(logDir, 'spawn.log')
  writeFileSync(log, '', 'utf8')
  const child = spawnChild(
    process.execPath,
    [
      join(runtime, `cli${PROGRAM_EXTENSION}`),
      'run',
      prompt,
      '--lifecycle',
      lifecycle,
      '--run-id',
      runId,
      ...extraArgs,
    ],
    {
      cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...env, CRUST_DB: dbPath, CRUST_DATA_DIR: dirname(dbPath) },
    },
  )
  child.stdout?.on('data', (chunk) => appendFileSync(log, chunk))
  child.stderr?.on('data', (chunk) => appendFileSync(log, chunk))
  child.unref()
  return { run_id: runId, pid: child.pid, log, reason: '' }
}
