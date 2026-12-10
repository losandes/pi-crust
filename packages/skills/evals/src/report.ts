import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TTranscript } from './judge'
import type { TAttempt } from './run-evals'
import type { TProcessResult } from './run-process'
import type { TStandInLogLine } from './stand-in'
import type { THostName, TWorkspaceChanges } from './workspace'

export type TSessionRecord = Readonly<{
  date: string
  host: THostName
  hostVersion: string
  model: string
  scenario: string
  attempt: number
  variant: string
  verdict: TAttempt['status']
  costUsd?: number
  tokens: TTranscript['tokens']
}>
export const announce =
  (say: (line: string) => void) =>
  (
    input: Readonly<{
      hosts: readonly Readonly<{
        name: string
        version: string
        model: string
      }>[]
      skillPackage: string
      variant: string
      count: number
      attempts: number
      timeoutSeconds: number
      maxBudgetUsd: number
    }>,
  ): void => {
    say(
      'pi-crust skill evaluations. These sessions call models and spend with their providers.',
    )
    for (const host of input.hosts)
      say(
        `  ${host.name} ${host.version} model ${host.model}; ${host.name === 'pi' ? 'no spending ceiling' : `ceiling $${input.maxBudgetUsd}`}; ${input.timeoutSeconds} s per session`,
      )
    say(`  skill package ${input.skillPackage}; variant: ${input.variant}`)
    say(`  scenarios ${input.count}, up to ${input.attempts} attempt each`)
  }
export const reportAttempt =
  (say: (line: string) => void) =>
  (
    input: Readonly<{
      host: string
      scenario: string
      attempt: number
      variant: string
      result: TAttempt
    }>,
  ): void => {
    const r = input.result
    say(
      `${input.host} ${input.scenario} attempt ${input.attempt} variant ${input.variant}: ${r.status.toUpperCase()}`,
    )
    if (r.status === 'failed')
      for (const f of r.failures) {
        say(`  expectation: ${f.expectation}`)
        say(`  evidence: ${f.evidence}`)
      }
    if (r.status === 'not run') say(`  ${r.reason}`)
    if (r.status === 'host failure') say(`  ${r.kind}: ${r.detail}`)
  }
export const recordSession =
  (paths: Readonly<{ sessionLog?: string; transcripts?: string }>) =>
  (
    input: Readonly<{
      record: TSessionRecord
      result: TProcessResult
      standInLog: readonly TStandInLogLine[]
      changes: TWorkspaceChanges
    }>,
  ): void => {
    if (paths.sessionLog)
      appendFileSync(paths.sessionLog, `${JSON.stringify(input.record)}\n`)
    if (paths.transcripts) {
      const directory = join(paths.transcripts, input.record.host)
      mkdirSync(directory, { recursive: true })
      const prefix = join(
        directory,
        `${input.record.scenario}.${input.record.attempt}`,
      )
      writeFileSync(
        `${prefix}.jsonl`,
        input.result.stdoutLines.map((l) => JSON.stringify(l)).join('\n') +
          '\n',
      )
      writeFileSync(
        `${prefix}.stand-in.jsonl`,
        `${input.standInLog.map((l) => JSON.stringify(l)).join('\n')}\n`,
      )
      writeFileSync(`${prefix}.changes.json`, JSON.stringify(input.changes))
    }
  }
export const spendSummary = (records: readonly TSessionRecord[]): string => {
  const total = records.reduce((sum, r) => sum + (r.costUsd ?? 0), 0)
  return `spend reported: $${total.toFixed(6)} over ${records.length} sessions; ${records.filter((r) => r.costUsd === undefined).length} sessions reported none`
}
