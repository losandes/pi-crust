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
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { claudeCodeAdapter } from './host-claude-code'
import { piAdapter, type THostAdapter } from './host-pi'
import { judge, type TTranscript, type TVerdict } from './judge'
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
import { loadScenarios, type TScenario } from './scenario'
import { applyVariant, loadVariant, type TVariant } from './variant'
import {
  buildWorkspace,
  closeWorkspace,
  executable,
  recordBaseline,
  type TWatchRepository,
  type TWorkspace,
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
type TOptions = Readonly<z.infer<typeof optionsSchema>>
type TEvaluation = Readonly<{
  opts: TOptions
  scenarios: readonly TScenario[]
  skillPackage: string
  variant: TVariant | undefined
}>
type TRunSettings = Readonly<{
  opts: TOptions
  skillPackage: string
  variant: TVariant | undefined
  env: Readonly<Record<string, string>>
}>
type TAvailableHost = Readonly<{
  adapter: THostAdapter
  binary: string
  model: string
  version: string
}>
type THostCheck =
  | TAvailableHost
  | Readonly<{
      adapter: THostAdapter
      model: string
      reason: string
    }>
type TAttemptInput = Readonly<{
  host: TAvailableHost
  scenario: TScenario
  attempt: number
}>
type TAttemptLabel = Readonly<{
  host: string
  scenario: string
  attempt: number
  variant: string
}>
type TAttemptOutcome = Readonly<{
  result: TAttempt
  record?: TSessionRecord
  invalidCopy?: string
}>
type TScenarioOutcome = Readonly<{
  passed: boolean
  records: readonly TSessionRecord[]
  invalidCopy: string | undefined
}>
type THostOutcome = Readonly<{
  passed: boolean
  records: readonly TSessionRecord[]
}>
type TAttemptPorts = Readonly<
  Pick<
    TEvalPorts,
    | 'env'
    | 'checkout'
    | 'tmpdir'
    | 'bunPath'
    | 'runProcess'
    | 'watchRepository'
    | 'say'
    | 'now'
  >
>
type TClosedWorkspace = Awaited<ReturnType<typeof closeWorkspace>>

const prepareOutputPaths =
  (tmpdir: string, skillPackage: string) =>
  (opts: TOptions, variant: TVariant | undefined) =>
    safeParseSettlement(() => {
      if (opts['session-log']) {
        mkdirSync(dirname(resolve(opts['session-log'])), { recursive: true })
        appendFileSync(opts['session-log'], '')
      }
      if (opts.transcripts) mkdirSync(opts.transcripts, { recursive: true })
      if (!variant) return
      const root = mkdtempSync(join(tmpdir, 'pi-crust-skill-eval-'))
      try {
        cpSync(skillPackage, join(root, 'package'), {
          recursive: true,
          filter: (path) => !path.endsWith('/evals'),
        })
        const result = applyVariant(variant)(join(root, 'package'))
        if (result.status === 'error') throw result.error
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    })

const loadEvaluation =
  ({ checkout, tmpdir }: Readonly<Pick<TEvalPorts, 'checkout' | 'tmpdir'>>) =>
  (argv: readonly string[]): TSettlement<TEvaluation> => {
    const parsed = parseOptions(argv)
    if (parsed.status === 'error') return parsed
    const opts = parsed.data
    const loaded = loadScenarios(join(import.meta.dirname, '../scenarios'))
    if (loaded.status === 'error') return loaded
    const scenarios = loaded.data.filter(
      (s) => !opts.scenario.length || opts.scenario.includes(s.name),
    )
    if (opts.scenario.some((name) => !loaded.data.some((s) => s.name === name)))
      return { status: 'error', error: new Error('unknown scenario') }
    const skill = safeParseSettlement(() =>
      realpathSync(opts['skill-package'] ?? join(checkout, 'packages/skills')),
    )
    if (skill.status === 'error') return skill
    const variantResult = opts.variant
      ? loadVariant(join(import.meta.dirname, '../variants'))(opts.variant)
      : ({ status: 'ok', data: undefined } as const)
    if (variantResult.status === 'error') return variantResult
    const variant = variantResult.data
    const ready = prepareOutputPaths(tmpdir, skill.data)(opts, variant)
    if (ready.status === 'error') return ready
    return {
      status: 'ok',
      data: { opts, scenarios, skillPackage: skill.data, variant },
    }
  }

const checkHost =
  (
    ports: Readonly<Pick<TEvalPorts, 'which' | 'runProcess' | 'checkout'>>,
    settings: TRunSettings,
  ) =>
  async (adapter: THostAdapter): Promise<THostCheck> => {
    const { opts, env, skillPackage } = settings
    const model =
      opts.model
        .filter((m) => m.startsWith(`${adapter.name}=`))
        .at(-1)
        ?.slice(adapter.name.length + 1) ?? DEFAULT_MODELS[adapter.name]
    const binary = ports.which(adapter.binary)
    if (!binary) return { adapter, model, reason: 'binary not installed' }
    const version = await ports.runProcess({
      command: binary,
      args: ['--version'],
      cwd: ports.checkout,
      env,
      timeoutSeconds: 30,
    })
    if (version.status === 'error' || version.data.exitCode !== 0)
      return { adapter, model, reason: 'host version check failed' }
    const signIn = adapter.signIn(model)
    const auth = await ports.runProcess({
      command: binary,
      args: signIn.args,
      cwd: ports.checkout,
      env,
      timeoutSeconds: 30,
    })
    if (auth.status === 'error' || !signIn.signedIn(auth.data))
      return { adapter, model, reason: 'not signed in' }
    if (adapter.listing) {
      const listing = adapter.listing(skillPackage)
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
        }
    }
    return { adapter, binary, model, version: version.data.stdout.trim() }
  }

const prepareAttemptWorkspace =
  (ports: TAttemptPorts, settings: TRunSettings) =>
  async (input: TAttemptInput): Promise<TSettlement<TWorkspace>> => {
    const built = await buildWorkspace(ports)({
      scenario: input.scenario,
      skillPackage: settings.skillPackage,
      ...(settings.variant ? { variant: settings.variant } : {}),
    })
    if (built.status === 'error') return built
    const staged = input.host.adapter.stage(built.data)
    const baseline =
      staged.status === 'ok'
        ? recordBaseline(ports.watchRepository)(staged.data)
        : staged
    if (baseline.status === 'error')
      rmSync(built.data.root, { recursive: true, force: true })
    return baseline
  }

const readCatalogue = (scenario: TScenario) => (workspace: TWorkspace) =>
  safeParseSettlement(() => {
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
        JSON.parse(readFileSync(join(workspace.root, 'stand-in.json'), 'utf8')),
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

const runSession =
  ({ runProcess }: Readonly<Pick<TEvalPorts, 'runProcess'>>, opts: TOptions) =>
  async (
    input: Readonly<{
      host: TAvailableHost
      scenario: TScenario
      workspace: TWorkspace
    }>,
  ): Promise<TProcessResult> => {
    const { host, scenario, workspace } = input
    const session = await runProcess({
      command: '/usr/bin/sandbox-exec',
      args: [
        '-p',
        workspace.sandboxProfile(host.adapter.writablePaths),
        host.binary,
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
    return session.status === 'ok'
      ? session.data
      : emptyProcess(session.error.message)
  }

const purgeSession =
  (
    ports: Readonly<Pick<TEvalPorts, 'runProcess' | 'checkout'>>,
    env: Readonly<Record<string, string>>,
  ) =>
  async (
    host: TAvailableHost,
    workspace: TWorkspace,
  ): Promise<string | undefined> => {
    if (!host.adapter.afterSession) return undefined
    const purged = await ports.runProcess({
      command: host.binary,
      args: host.adapter.afterSession(workspace),
      cwd: ports.checkout,
      env,
      timeoutSeconds: 30,
    })
    if (purged.status === 'error') return purged.error.message
    if (purged.data.exitCode === 0) return undefined
    if (
      `${purged.data.stdout}\n${purged.data.stderr}`.includes(
        'No Claude Code project state found',
      )
    )
      return undefined
    return `Claude Code purge failed: ${purged.data.stderr || purged.data.stdout}`
  }

const skillCopyFailure = (transcript: TTranscript): string | undefined => {
  if (transcript.skillCopy.status === 'loaded') return undefined
  return transcript.skillCopy.status === 'second copy'
    ? 'second pi-crust skill loaded'
    : 'skill copy not loaded'
}

const deriveAttempt = (
  input: Readonly<{
    purgeFailure: string | undefined
    transcript: TTranscript
    closed: TClosedWorkspace
    verdict: TVerdict | undefined
  }>,
): TAttempt => {
  const { purgeFailure, transcript, closed, verdict } = input
  if (purgeFailure)
    return { status: 'host failure', kind: 'host error', detail: purgeFailure }
  if (transcript.hostFailure)
    return { status: 'host failure', ...transcript.hostFailure }
  const copyFailure = skillCopyFailure(transcript)
  if (copyFailure)
    return { status: 'host failure', kind: 'host error', detail: copyFailure }
  if (closed.status === 'error')
    return {
      status: 'host failure',
      kind: 'host error',
      detail: closed.error.message,
    }
  if (closed.data.dataEntries.length)
    return {
      status: 'failed',
      failures: [
        {
          expectation: 'no run data is written',
          evidence: closed.data.dataEntries.join(', '),
        },
      ],
    }
  if (verdict?.passed) return { status: 'passed' }
  return { status: 'failed', failures: verdict?.failures ?? [] }
}

const reportNotRun =
  (say: TEvalPorts['say'], label: TAttemptLabel) =>
  (reason: string): TAttemptOutcome => {
    const result: TAttempt = { status: 'not run', reason }
    reportAttempt(say)({ ...label, result })
    return { result }
  }

const runAttempt =
  (ports: TAttemptPorts, settings: TRunSettings) =>
  async (input: TAttemptInput): Promise<TAttemptOutcome> => {
    const { host, scenario, attempt } = input
    const { opts } = settings
    const label = {
      host: host.adapter.name,
      scenario: scenario.name,
      attempt,
      variant: opts.variant ?? 'none',
    }
    const notRun = reportNotRun(ports.say, label)
    const prepared = await prepareAttemptWorkspace(ports, settings)(input)
    if (prepared.status === 'error') return notRun(prepared.error.message)
    const workspace = prepared.data
    const catalogue = readCatalogue(scenario)(workspace)
    if (catalogue.status === 'error') {
      await closeWorkspace(workspace)
      return notRun(`catalogue could not be read: ${catalogue.error.message}`)
    }
    const processResult = await runSession(
      ports,
      opts,
    )({ host, scenario, workspace })
    const transcript = host.adapter.transcript({
      result: processResult,
      workspace,
    })
    const purgeFailure = await purgeSession(ports, settings.env)(
      host,
      workspace,
    )
    const closed = await closeWorkspace(workspace)
    const verdict =
      closed.status === 'ok'
        ? judge(scenario, {
            ...closed.data,
            dataDir: workspace.dataDir,
            catalogue: catalogue.data,
          })(transcript)
        : undefined
    const result = deriveAttempt({ purgeFailure, transcript, closed, verdict })
    const invalidCopy = transcript.hostFailure
      ? undefined
      : skillCopyFailure(transcript)
    if (transcript.skillCopy.status === 'loaded')
      ports.say(`  skill copy loaded: ${transcript.skillCopy.path}`)
    const record: TSessionRecord = {
      date: ports.now().toISOString(),
      host: host.adapter.name,
      hostVersion: host.version,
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
    if (closed.status === 'ok')
      recordSession({
        ...(opts['session-log'] ? { sessionLog: opts['session-log'] } : {}),
        ...(opts.transcripts ? { transcripts: opts.transcripts } : {}),
      })({ record, result: processResult, ...closed.data })
    reportAttempt(ports.say)({ ...label, result })
    return { result, record, ...(invalidCopy ? { invalidCopy } : {}) }
  }

const runScenario =
  (ports: TAttemptPorts, settings: TRunSettings, host: TAvailableHost) =>
  async (scenario: TScenario): Promise<TScenarioOutcome> => {
    const attempts = await Array.from(
      { length: settings.opts.attempts },
      (_, index) => index + 1,
    ).reduce(async (pending, attempt) => {
      const previous = await pending
      const last = previous.at(-1)
      if (last?.result.status === 'passed' || last?.invalidCopy) return previous
      const outcome = await runAttempt(
        ports,
        settings,
      )({ host, scenario, attempt })
      return [...previous, outcome]
    }, Promise.resolve<readonly TAttemptOutcome[]>([]))
    const last = attempts.at(-1)
    const passed = last?.result.status === 'passed'
    ports.say(
      `${host.adapter.name} ${scenario.name}: ${passed ? 'PASS' : 'FAIL'}; ${attempts.length} attempts; variant ${settings.opts.variant ?? 'none'}`,
    )
    return {
      passed,
      records: attempts.flatMap((a) => (a.record ? [a.record] : [])),
      invalidCopy: last?.invalidCopy,
    }
  }

const runHost =
  (
    ports: TAttemptPorts,
    settings: TRunSettings,
    scenarios: readonly TScenario[],
  ) =>
  async (host: TAvailableHost): Promise<THostOutcome> => {
    ports.say(
      `${host.adapter.name} ${host.version}, ${host.model}, ${ports.now().toISOString()}`,
    )
    const progress = await scenarios.reduce(
      async (pending, scenario) => {
        const previous = await pending
        if (previous.invalidCopy) {
          ports.say(
            `${host.adapter.name} ${scenario.name}: NOT EVALUATED: skill copy not loaded`,
          )
          return {
            scenarios: [
              ...previous.scenarios,
              { passed: false, records: [], invalidCopy: previous.invalidCopy },
            ],
            invalidCopy: previous.invalidCopy,
          }
        }
        const result = await runScenario(ports, settings, host)(scenario)
        return {
          scenarios: [...previous.scenarios, result],
          invalidCopy: result.invalidCopy,
        }
      },
      Promise.resolve<
        Readonly<{
          scenarios: readonly TScenarioOutcome[]
          invalidCopy: string | undefined
        }>
      >({ scenarios: [], invalidCopy: undefined }),
    )
    if (progress.invalidCopy)
      for (const scenario of scenarios)
        ports.say(
          `${host.adapter.name} ${scenario.name}: NOT EVALUATED: ${progress.invalidCopy}; all earlier verdicts invalidated`,
        )
    const records = progress.scenarios.flatMap((s) => s.records)
    ports.say(`${host.adapter.name} ${spendSummary(records)}`)
    return {
      passed:
        !progress.invalidCopy && progress.scenarios.every((s) => s.passed),
      records,
    }
  }

export const runEvals =
  (ports: TEvalPorts) =>
  async (argv: readonly string[]): Promise<number> => {
    const loaded = loadEvaluation(ports)(argv)
    if (loaded.status === 'error') {
      ports.warn(loaded.error.message)
      return 2
    }
    const { opts, scenarios, skillPackage, variant } = loaded.data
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
    const settings: TRunSettings = { opts, skillPackage, variant, env }
    const checked = await Promise.allSettled(
      adapters.map(checkHost(ports, settings)),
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
        version: a.version,
      })),
      skillPackage,
      variant: opts.variant ?? 'none',
      count: scenarios.length,
      attempts: opts.attempts,
      timeoutSeconds: opts['timeout-seconds'],
      maxBudgetUsd: opts['max-budget-usd'],
    })
    const results = await available.reduce(async (pending, host) => {
      const previous = await pending
      const result = await runHost(ports, settings, scenarios)(host)
      return [...previous, result]
    }, Promise.resolve<readonly THostOutcome[]>([]))
    const records = results.flatMap((r) => r.records)
    const passed =
      !unavailable.length &&
      results.length === adapters.length &&
      results.every((r) => r.passed)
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
