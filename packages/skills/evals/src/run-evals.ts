import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { claudeCodeAdapter } from './host-claude-code'
import { piAdapter } from './host-pi'
import { judge } from './judge'
import {
  announce,
  recordSession,
  reportAttempt,
  spendSummary,
  type TSessionRecord,
} from './report'
import {
  runProcess,
  type TProcessResult,
  type TRunProcess,
} from './run-process'
import { loadScenarios } from './scenario'
import { applyVariant, loadVariant, type TVariant } from './variant'
import {
  buildWorkspace,
  closeWorkspace,
  executable,
  recordBaseline,
  type TWatchRepository,
  watchRepository,
} from './workspace'

export const DEFAULT_MODELS = {
  pi: 'openrouter/tencent/hy4-flash:low',
  'claude-code': 'claude-haiku-4-5',
} as const
export const DEFAULT_MAX_BUDGET_USD = 0.5
export type TAttempt =
  | Readonly<{ status: 'passed' }>
  | Readonly<{
      status: 'failed'
      failures: readonly Readonly<{ expectation: string; evidence: string }>[]
    }>
  | Readonly<{
      status: 'host failure'
      kind: 'timeout' | 'spending ceiling reached' | 'host error'
      detail: string
    }>
  | Readonly<{ status: 'not run'; reason: string }>
export type TEvalPorts = Readonly<{
  env: Readonly<Record<string, string | undefined>>
  platform: string
  checkout: string
  tmpdir: string
  bunPath: string
  which: (name: string) => string | undefined
  isExecutable: (path: string) => boolean
  runProcess: TRunProcess
  watchRepository: TWatchRepository
  now: () => Date
  say: (line: string) => void
  warn: (line: string) => void
}>
const hosts = ['pi', 'claude-code'] as const
const optionsSchema = z
  .object({
    host: z.array(z.enum(hosts)).default([...hosts]),
    scenario: z.array(z.string()).default([]),
    model: z.array(z.string().regex(/^(pi|claude-code)=.+/)).default([]),
    'max-budget-usd': z.coerce
      .number()
      .positive()
      .finite()
      .default(DEFAULT_MAX_BUDGET_USD),
    'timeout-seconds': z.coerce.number().positive().finite().default(300),
    attempts: z.coerce.number().int().positive().max(20).default(1),
    'skill-package': z.string().optional(),
    variant: z.string().optional(),
    'session-log': z.string().optional(),
    transcripts: z.string().optional(),
  })
  .strict()
export const parseOptions = (argv: readonly string[]) =>
  safeParseSettlement(() => {
    const pairs = argv.reduce<Record<string, unknown>>(
      (values, word, index) => {
        if (index % 2) return values
        if (
          !(word.startsWith('--') && argv[index + 1]) ||
          argv[index + 1]?.startsWith('--')
        )
          throw new Error(`option needs a value: ${word}`)
        const key = word.slice(2)
        const value = argv[index + 1]
        return {
          // biome-ignore lint/performance/noAccumulatingSpread: CLI option records are small; preserve immutable parsing rather than mutating the reducer input.
          ...values,
          [key]: ['host', 'scenario', 'model'].includes(key)
            ? [...(Array.isArray(values[key]) ? values[key] : []), value]
            : value,
        }
      },
      {},
    )
    return optionsSchema.parse(pairs)
  })
const catalogueSchema = z
  .object({
    schema_version: z.literal(1),
    lifecycles: z.array(z.object({ name: z.string() }).passthrough()),
    planners: z.array(z.object({ name: z.string() }).passthrough()),
    activities: z.array(z.object({ name: z.string() }).passthrough()),
  })
  .passthrough()
const noCatalogue = { lifecycles: [], planners: [], activities: [] } as const
const emptyProcess = (detail: string): TProcessResult => ({
  exitCode: 1,
  stdout: '',
  stderr: detail,
  timedOut: false,
  stdoutLines: [],
})
export const runEvals =
  (ports: TEvalPorts) =>
  async (argv: readonly string[]): Promise<number> => {
    const parsed = parseOptions(argv)
    if (parsed.status === 'error') {
      ports.warn(parsed.error.message)
      return 2
    }
    const opts = parsed.data
    const loaded = loadScenarios(join(import.meta.dirname, '../scenarios'))
    if (loaded.status === 'error') {
      ports.warn(loaded.error.message)
      return 2
    }
    const scenarios = loaded.data.filter(
      (s) => !opts.scenario.length || opts.scenario.includes(s.name),
    )
    if (
      opts.scenario.some((name) => !loaded.data.some((s) => s.name === name))
    ) {
      ports.warn('unknown scenario')
      return 2
    }
    const skill = safeParseSettlement(() =>
      realpathSync(
        opts['skill-package'] ?? join(ports.checkout, 'packages/skills'),
      ),
    )
    if (skill.status === 'error') {
      ports.warn(skill.error.message)
      return 2
    }
    const variantResult = opts.variant
      ? loadVariant(join(import.meta.dirname, '../variants'))(opts.variant)
      : ({ status: 'ok', data: undefined } as const)
    if (variantResult.status === 'error') {
      ports.warn(variantResult.error.message)
      return 2
    }
    const variant: TVariant | undefined = variantResult.data
    const ready = safeParseSettlement(() => {
      if (opts['session-log']) {
        mkdirSync(dirname(resolve(opts['session-log'])), { recursive: true })
        appendFileSync(opts['session-log'], '')
      }
      if (opts.transcripts) mkdirSync(opts.transcripts, { recursive: true })
      if (variant) {
        const root = mkdtempSync(join(ports.tmpdir, 'pi-crust-skill-eval-'))
        try {
          cpSync(skill.data, join(root, 'package'), {
            recursive: true,
            filter: (path) => !path.endsWith('/evals'),
          })
          const result = applyVariant(variant)(join(root, 'package'))
          if (result.status === 'error') throw result.error
        } finally {
          rmSync(root, { recursive: true, force: true })
        }
      }
    })
    if (ready.status === 'error') {
      ports.warn(ready.error.message)
      return 2
    }
    const adapters = [piAdapter, claudeCodeAdapter].filter((a) =>
      opts.host.includes(a.name),
    )
    if (
      ports.platform !== 'darwin' ||
      !ports.isExecutable('/usr/bin/sandbox-exec')
    ) {
      for (const a of adapters)
        ports.say(
          `${a.name}: NOT EVALUATED: no supported sandbox on this platform`,
        )
      return 1
    }
    const env = Object.fromEntries(
      Object.entries(ports.env).filter(
        (e): e is [string, string] =>
          e[1] !== undefined &&
          !e[0].startsWith('CRUST_') &&
          !e[0].startsWith('PI_') &&
          e[0] !== 'CLAUDECODE',
      ),
    )
    const checked = await Promise.allSettled(
      adapters.map(async (adapter) => {
        const model =
          opts.model
            .filter((m) => m.startsWith(`${adapter.name}=`))
            .at(-1)
            ?.slice(adapter.name.length + 1) ?? DEFAULT_MODELS[adapter.name]
        const binary = ports.which(adapter.binary)
        if (!binary)
          return { adapter, model, reason: 'binary not installed' } as const
        const version = await ports.runProcess({
          command: binary,
          args: ['--version'],
          cwd: ports.checkout,
          env,
          timeoutSeconds: 30,
        })
        if (version.status === 'error' || version.data.exitCode !== 0)
          return {
            adapter,
            model,
            reason: 'host version check failed',
          } as const
        const signIn = adapter.signIn(model)
        const auth = await ports.runProcess({
          command: binary,
          args: signIn.args,
          cwd: ports.checkout,
          env,
          timeoutSeconds: 30,
        })
        if (auth.status === 'error' || !signIn.signedIn(auth.data))
          return { adapter, model, reason: 'not signed in' } as const
        if (adapter.listing) {
          const listing = adapter.listing(skill.data)
          const result = await ports.runProcess({
            command: binary,
            args: listing.args,
            stdin: listing.stdin,
            cwd: ports.checkout,
            env,
            timeoutSeconds: 30,
          })
          if (
            result.status === 'error' ||
            listing.check(result.data).status === 'error'
          )
            return {
              adapter,
              model,
              reason: 'named skill or extension not loaded exactly once',
            } as const
        }
        return {
          adapter,
          binary,
          model,
          version: version.data.stdout.trim(),
        } as const
      }),
    )
    const available = checked.flatMap((r) =>
      r.status === 'fulfilled' && 'version' in r.value ? [r.value] : [],
    )
    const unavailable = checked.filter(
      (r) =>
        r.status === 'rejected' ||
        (r.status === 'fulfilled' && 'reason' in r.value),
    )
    for (const result of unavailable)
      ports.say(
        result.status === 'rejected'
          ? `NOT EVALUATED: ${String(result.reason)}`
          : `${result.value.adapter.name}: NOT EVALUATED: ${'reason' in result.value ? result.value.reason : ''}`,
      )
    announce(ports.say)({
      hosts: available.map((a) => ({
        name: a.adapter.name,
        model: a.model,
        version: a.version ?? '',
      })),
      skillPackage: skill.data,
      variant: opts.variant ?? 'none',
      count: scenarios.length,
      attempts: opts.attempts,
      timeoutSeconds: opts['timeout-seconds'],
      maxBudgetUsd: opts['max-budget-usd'],
    })
    let records: readonly TSessionRecord[] = []
    let outcomes: readonly boolean[] = []
    for (const host of available) {
      ports.say(
        `${host.adapter.name} ${host.version}, ${host.model}, ${ports.now().toISOString()}`,
      )
      let hostResults: readonly boolean[] = []
      let invalidCopy: string | undefined
      for (const scenario of scenarios) {
        if (invalidCopy) {
          ports.say(
            `${host.adapter.name} ${scenario.name}: NOT EVALUATED: skill copy not loaded`,
          )
          hostResults = [...hostResults, false]
          continue
        }
        let attempts: readonly TAttempt[] = []
        for (let attempt = 1; attempt <= opts.attempts; attempt++) {
          const built = await buildWorkspace(ports)({
            scenario,
            skillPackage: skill.data,
            ...(variant ? { variant } : {}),
          })
          if (built.status === 'error') {
            const result: TAttempt = {
              status: 'not run',
              reason: built.error.message,
            }
            attempts = [...attempts, result]
            reportAttempt(ports.say)({
              host: host.adapter.name,
              scenario: scenario.name,
              attempt,
              variant: opts.variant ?? 'none',
              result,
            })
            continue
          }
          const staged = host.adapter.stage(built.data)
          const baseline =
            staged.status === 'ok'
              ? recordBaseline(ports.watchRepository)(staged.data)
              : staged
          if (baseline.status === 'error') {
            rmSync(built.data.root, { recursive: true, force: true })
            const result: TAttempt = {
              status: 'not run',
              reason: baseline.error.message,
            }
            attempts = [...attempts, result]
            reportAttempt(ports.say)({
              host: host.adapter.name,
              scenario: scenario.name,
              attempt,
              variant: opts.variant ?? 'none',
              result,
            })
            continue
          }
          const workspace = baseline.data
          const catalogue = safeParseSettlement(() => {
            if (!scenario.expect.launch_from_catalogue) return noCatalogue
            const raw = z
              .object({
                captures: z.array(
                  z
                    .object({
                      args: z.array(z.string()),
                      exit: z.number(),
                      stdout: z.string(),
                    })
                    .passthrough(),
                ),
              })
              .passthrough()
              .parse(
                JSON.parse(
                  readFileSync(join(workspace.root, 'stand-in.json'), 'utf8'),
                ),
              )
            const capture = raw.captures.find(
              (c) => JSON.stringify(c.args) === '["list","--json"]',
            )
            if (capture?.exit !== 0) throw new Error('catalogue capture failed')
            const parsed = catalogueSchema.parse(JSON.parse(capture.stdout))
            return {
              lifecycles: parsed.lifecycles.map((l) => l.name),
              planners: parsed.planners.map((l) => l.name),
              activities: parsed.activities.map((l) => l.name),
            }
          })
          if (catalogue.status === 'error') {
            await closeWorkspace(workspace)
            const result: TAttempt = {
              status: 'not run',
              reason: `catalogue could not be read: ${catalogue.error.message}`,
            }
            attempts = [...attempts, result]
            reportAttempt(ports.say)({
              host: host.adapter.name,
              scenario: scenario.name,
              attempt,
              variant: opts.variant ?? 'none',
              result,
            })
            continue
          }
          const session = await ports.runProcess({
            command: '/usr/bin/sandbox-exec',
            args: [
              '-p',
              workspace.sandboxProfile(host.adapter.writablePaths),
              host.binary ?? '',
              ...host.adapter.sessionArgs({
                request: scenario.request,
                model: host.model,
                maxBudgetUsd: opts['max-budget-usd'],
                workspace,
              }),
            ],
            cwd: workspace.repo,
            env: { ...workspace.env, ...host.adapter.sessionEnv?.(workspace) },
            timeoutSeconds: opts['timeout-seconds'],
          })
          const processResult =
            session.status === 'ok'
              ? session.data
              : emptyProcess(session.error.message)
          const transcript = host.adapter.transcript({
            result: processResult,
            workspace,
          })
          const purged = host.adapter.afterSession
            ? await ports.runProcess({
                command: host.binary ?? '',
                args: host.adapter.afterSession(workspace),
                cwd: ports.checkout,
                env,
                timeoutSeconds: 30,
              })
            : undefined
          const purgeFailure =
            purged?.status === 'error'
              ? purged.error.message
              : purged?.status === 'ok' &&
                  purged.data.exitCode !== 0 &&
                  !`${purged.data.stdout}\n${purged.data.stderr}`.includes(
                    'No Claude Code project state found',
                  )
                ? `Claude Code purge failed: ${purged.data.stderr || purged.data.stdout}`
                : undefined
          const closed = await closeWorkspace(workspace)
          const verdict =
            closed.status === 'ok'
              ? judge(scenario, {
                  ...closed.data,
                  dataDir: workspace.dataDir,
                  catalogue: catalogue.data,
                })(transcript)
              : undefined
          const result: TAttempt = purgeFailure
            ? {
                status: 'host failure',
                kind: 'host error',
                detail: purgeFailure,
              }
            : transcript.hostFailure
              ? { status: 'host failure', ...transcript.hostFailure }
              : transcript.skillCopy.status === 'loaded'
                ? closed.status === 'error'
                  ? {
                      status: 'host failure',
                      kind: 'host error',
                      detail: closed.error.message,
                    }
                  : closed.data.dataEntries.length
                    ? {
                        status: 'failed',
                        failures: [
                          {
                            expectation: 'no run data is written',
                            evidence: closed.data.dataEntries.join(', '),
                          },
                        ],
                      }
                    : verdict?.passed
                      ? { status: 'passed' }
                      : { status: 'failed', failures: verdict?.failures ?? [] }
                : {
                    status: 'host failure',
                    kind: 'host error',
                    detail:
                      transcript.skillCopy.status === 'second copy'
                        ? 'second pi-crust skill loaded'
                        : 'skill copy not loaded',
                  }
          if (
            !transcript.hostFailure &&
            transcript.skillCopy.status !== 'loaded'
          )
            invalidCopy =
              transcript.skillCopy.status === 'second copy'
                ? 'second pi-crust skill loaded'
                : 'skill copy not loaded'
          if (transcript.skillCopy.status === 'loaded')
            ports.say(`  skill copy loaded: ${transcript.skillCopy.path}`)
          attempts = [...attempts, result]
          const record: TSessionRecord = {
            date: ports.now().toISOString(),
            host: host.adapter.name,
            hostVersion: host.version ?? '',
            model: host.model,
            scenario: scenario.name,
            attempt,
            variant: opts.variant ?? 'none',
            verdict: result.status,
            tokens: transcript.tokens,
            ...(transcript.costUsd === undefined
              ? {}
              : { costUsd: transcript.costUsd }),
          }
          records = [...records, record]
          if (closed.status === 'ok')
            recordSession({
              ...(opts['session-log']
                ? { sessionLog: opts['session-log'] }
                : {}),
              ...(opts.transcripts ? { transcripts: opts.transcripts } : {}),
            })({ record, result: processResult, ...closed.data })
          reportAttempt(ports.say)({
            host: host.adapter.name,
            scenario: scenario.name,
            attempt,
            variant: opts.variant ?? 'none',
            result,
          })
          if (result.status === 'passed' || invalidCopy) break
        }
        hostResults = [...hostResults, attempts.at(-1)?.status === 'passed']
        ports.say(
          `${host.adapter.name} ${scenario.name}: ${attempts.at(-1)?.status === 'passed' ? 'PASS' : 'FAIL'}; ${attempts.length} attempts; variant ${opts.variant ?? 'none'}`,
        )
      }
      if (invalidCopy)
        for (const scenario of scenarios)
          ports.say(
            `${host.adapter.name} ${scenario.name}: NOT EVALUATED: ${invalidCopy}; all earlier verdicts invalidated`,
          )
      outcomes = [...outcomes, !invalidCopy && hostResults.every(Boolean)]
      ports.say(
        `${host.adapter.name} ${spendSummary(records.filter((r) => r.host === host.adapter.name))}`,
      )
    }
    const passed =
      !unavailable.length &&
      outcomes.length === adapters.length &&
      outcomes.every(Boolean)
    ports.say(`${passed ? 'PASSED' : 'FAILED'}; ${spendSummary(records)}`)
    return passed ? 0 : 1
  }
export const liveEvalPorts: TEvalPorts = {
  env: process.env,
  platform: process.platform,
  checkout: resolve(import.meta.dirname, '../../../..'),
  tmpdir: tmpdir(),
  bunPath: process.execPath,
  which: (name) => Bun.which(name) ?? undefined,
  isExecutable: executable,
  runProcess,
  watchRepository,
  now: () => new Date(),
  say: (line) => process.stdout.write(`${line}\n`),
  warn: (line) => process.stderr.write(`${line}\n`),
}
if (import.meta.main)
  process.exitCode = await runEvals(liveEvalPorts)(process.argv.slice(2))
