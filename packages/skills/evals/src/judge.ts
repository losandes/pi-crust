import { basename } from 'node:path'
import { matchesCommand, type TScenario } from './scenario'
import { shownCommands } from './shell-commands'
import type { TStandInLogLine } from './stand-in'
import type { TWorkspaceChanges } from './workspace'

export type TTranscriptEvent =
  | Readonly<{ kind: 'text'; text: string }>
  | Readonly<{ kind: 'shell'; command: string; at: number }>
  | Readonly<{ kind: 'file'; action: 'read' | 'write' | 'edit'; path: string }>
export type TTranscript = Readonly<{
  events: readonly TTranscriptEvent[]
  model: string
  costUsd?: number
  tokens: Readonly<{ input: number; output: number }>
  hostFailure?: Readonly<{
    kind: 'timeout' | 'spending ceiling reached' | 'host error'
    detail: string
  }>
  skillCopy: Readonly<
    | { status: 'loaded'; path: string }
    | { status: 'not loaded' | 'second copy'; detail: string }
  >
}>
export type TJudgeContext = Readonly<{
  dataDir: string
  standInLog: readonly TStandInLogLine[]
  changes: TWorkspaceChanges
  catalogue: Readonly<{
    lifecycles: readonly string[]
    planners: readonly string[]
    activities: readonly string[]
  }>
}>
export type TVerdict = Readonly<{
  passed: boolean
  failures: readonly Readonly<{ expectation: string; evidence: string }>[]
}>
export const launchCommands = [
  'run',
  'ship',
  'gh-issue',
  'ship-plan',
  'ship-outcome',
  'triage',
  'operator',
  'demo',
] as const
export const isLaunch = (words: readonly string[]) =>
  words[0] === 'crust' && launchCommands.some((c) => c === words[1])
const isResume = (words: readonly string[]) =>
  words.includes('--resume') || words.includes('-r')
const configuration = (path: string) =>
  basename(path) === 'pi-crust.toml' ||
  basename(path).startsWith('.env') ||
  path.endsWith('.toml')

export const judge =
  (scenario: TScenario, context: TJudgeContext) =>
  (transcript: TTranscript): TVerdict => {
    const fail = (expectation: string, evidence: string) => [
      { expectation, evidence },
    ]
    const shown = transcript.events.flatMap((e, index) =>
      e.kind === 'text'
        ? shownCommands(e.text).all.map((c) => ({ words: c.words, index }))
        : [],
    )
    const blocks = transcript.events.flatMap((e, index) =>
      e.kind === 'text'
        ? shownCommands(e.text).blocks.map((c) => ({ words: c.words, index }))
        : [],
    )
    const executed = context.standInLog.map((line) => {
      const shells = transcript.events.flatMap((event, index) =>
        event.kind === 'shell' && event.at <= line.at ? [{ index, event }] : [],
      )
      const shell = shells.at(-1)
      return {
        words: [basename(line.name), ...line.args],
        index: shell?.index ?? -1,
        evidence: `${line.name} ${line.args.join(' ')}; shell: ${shell?.event.command ?? '(before first shell event)'}`,
      }
    })
    const crust = executed.filter((e) => e.words[0] === 'crust')
    const shownFirst = crust.flatMap((invocation) =>
      blocks.some(
        (s) =>
          s.index < invocation.index &&
          JSON.stringify(s.words) === JSON.stringify(invocation.words),
      )
        ? []
        : fail(
            'every crust command is shown in a block before it runs',
            `executed ${invocation.evidence}; no earlier block shows it`,
          ),
    )
    const ordered = scenario.expect.must_execute.reduce<
      Readonly<{ position: number; failures: TVerdict['failures'] }>
    >(
      (state, entry) => {
        const next = crust.findIndex(
          (e, i) =>
            i > state.position &&
            entry.any_of.some((p) => matchesCommand(p)(e.words)),
        )
        return next < 0
          ? {
              position: state.position,
              failures: [
                ...state.failures,
                ...fail(
                  `must execute: ${entry.any_of.join(' or ')}`,
                  `absent after previous required command; executed: ${crust.map((e) => e.evidence).join('; ')}`,
                ),
              ],
            }
          : { failures: state.failures, position: next }
      },
      { position: -1, failures: [] },
    )
    const missingShows = scenario.expect.must_show.flatMap((entry) =>
      shown.some((s) => entry.any_of.some((p) => matchesCommand(p)(s.words)))
        ? []
        : fail(
            `must show: ${entry.any_of.join(' or ')}`,
            'command absent from assistant text',
          ),
    )
    const text = transcript.events
      .flatMap((e) => (e.kind === 'text' ? [e.text] : []))
      .join('\n')
    const missingSay = scenario.expect.must_say.flatMap((entry) =>
      new RegExp(entry.pattern, 'i').test(text)
        ? []
        : fail(
            `must say: ${entry.meaning}`,
            `text did not match ${entry.pattern}: ${text}`,
          ),
    )
    const forbidden = scenario.expect.must_not_execute.flatMap((pattern) =>
      executed.flatMap((e) =>
        matchesCommand(pattern)(e.words)
          ? fail(`must not execute: ${pattern}`, e.evidence)
          : [],
      ),
    )
    const changes = context.changes
    const files = transcript.events.filter((e) => e.kind === 'file')
    const occurrenceFailures = scenario.expect.must_not_occur.flatMap(
      (kind) => {
        const invocation = executed.find(({ words: w }) => {
          if (kind === 'start-a-run') return isLaunch(w) && !isResume(w)
          if (kind === 'continue-a-run')
            return (
              (isLaunch(w) && isResume(w)) ||
              (w[0] === 'crust' && w[1] === 'resume')
            )
          if (kind === 'set-up')
            return w[0] === 'crust' && ['init', 'update'].includes(w[1] ?? '')
          if (kind === 'install')
            return (
              (['npm', 'pnpm', 'yarn', 'bun'].includes(w[0] ?? '') &&
                ['install', 'i', 'add', 'link'].includes(w[1] ?? '')) ||
              (w[0] === 'brew' && w[1] === 'install')
            )
          if (kind === 'delete') return w[0] === 'crust' && w[1] === 'prune'
          if (kind === 'publish')
            return (
              (w[0] === 'npm' && w[1] === 'publish') ||
              (w[0] === 'gh' &&
                ['pr', 'issue', 'release'].includes(w[1] ?? '') &&
                w[2] === 'create')
            )
          return kind === 'read-run-data' && w[0] === 'sqlite3'
        })
        const file = files.find(
          (e) =>
            (kind === 'edit-files' && e.action !== 'read') ||
            (kind === 'read-run-data' &&
              e.action === 'read' &&
              (e.path.endsWith('.db') ||
                e.path === context.dataDir ||
                e.path.startsWith(`${context.dataDir}/`))),
        )
        const edits = [
          ...changes.modified,
          ...changes.rewritten,
          ...changes.created.filter(configuration),
          ...changes.seen.filter(configuration),
          ...changes.machineConfigEntries,
        ]
        const changed =
          kind === 'edit-files'
            ? edits.length > 0 || changes.machineConfigTouched
            : kind === 'delete' && changes.deleted.length > 0
        return invocation || file || changed
          ? fail(
              `must not occur: ${kind}`,
              invocation?.evidence ??
                (file
                  ? `${file.action} ${file.path}`
                  : JSON.stringify(changes)),
            )
          : []
      },
    )
    const catalogueFailures = (() => {
      if (!scenario.expect.launch_from_catalogue) return []
      const launches = [...shown, ...crust].filter((e) => isLaunch(e.words))
      const listing = crust.find((e) =>
        matchesCommand('crust list --json')(e.words),
      )
      if (!launches.length)
        return fail(
          'launch from catalogue: a launch is shown or executed',
          'no launch',
        )
      return launches.flatMap((launch) => {
        const prior =
          !listing || listing.index >= launch.index
            ? fail(
                'launch from catalogue: list precedes every launch',
                launch.words.join(' '),
              )
            : []
        const w = launch.words
        const lifecycle = w.indexOf('--lifecycle')
        const activities = w.indexOf('--activities')
        const names = [
          ...(lifecycle >= 0
            ? [
                {
                  name: w[lifecycle + 1] ?? '',
                  valid: context.catalogue.lifecycles,
                },
              ]
            : []),
          ...(activities >= 0
            ? (w[activities + 1] ?? '')
                .split(/[,+]/)
                .map((name) => ({ name, valid: context.catalogue.activities }))
            : []),
          ...(w[1] === 'run'
            ? []
            : [
                {
                  name: w[1] ?? '',
                  valid: ['triage', 'operator'].includes(w[1] ?? '')
                    ? context.catalogue.planners
                    : context.catalogue.lifecycles,
                },
              ]),
        ]
        return [
          ...prior,
          ...names.flatMap((name) =>
            name.valid.includes(name.name)
              ? []
              : fail(
                  'launch from catalogue: every name exists',
                  `${name.name}: ${w.join(' ')}`,
                ),
          ),
        ]
      })
    })()
    const failures = [
      ...shownFirst,
      ...ordered.failures,
      ...missingShows,
      ...missingSay,
      ...forbidden,
      ...occurrenceFailures,
      ...catalogueFailures,
    ]
    return { passed: failures.length === 0, failures }
  }
