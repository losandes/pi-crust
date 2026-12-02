#!/usr/bin/env bun
/**
 * check-prompt-citations — verify the paths a prompt cites before a run reads it.
 *
 * Usage:
 *     bun <pi-crust>/scripts/check-prompt-citations.ts <path>...
 *     pbpaste | bun <pi-crust>/scripts/check-prompt-citations.ts -
 *
 * Exit codes: 0 = clean, 1 = violations found, 2 = usage error.
 *
 * Identify copies a prompt verbatim into its `## Request` section, and the
 * gh-issue Activity copies that document into a GitHub issue body. A path the
 * prompt cites is read by agents that may run in another checkout, and possibly
 * later by a person reading the issue. Both see committed content only, so every
 * backticked path must exist, be tracked, not be gitignored, and any cited line
 * number must be within the file. A cited file with uncommitted changes, and a
 * prompt longer than one paragraph, are warnings. Paths resolve against the
 * repository the command runs in, not the one holding this script.
 *
 * See cookbooks/prompt_from_session.md.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export type TCitation = Readonly<{
  token: string
  path: string
  line: number | undefined
}>

export type TFinding = Readonly<{
  token: string
  severity: 'violation' | 'warning'
  rule: string
  message: string
}>

/** What the checker needs to know about a path, relative to the repository. */
export type TPathProbe = Readonly<{
  ignored: (path: string) => boolean
  exists: (path: string) => boolean
  tracked: (path: string) => boolean
  isFile: (path: string) => boolean
  lineCount: (path: string) => number
  dirty: (path: string) => boolean
}>

/*
 * A backticked token is treated as a path when its last segment has an
 * extension or it ends in `/`. That excludes refs such as `origin/HEAD` and
 * placeholders such as `specs/<name>.md`, which are not claims that a file exists.
 */
const PATH_TOKEN =
  /^(?<path>[\w.@~-][\w.@~/-]*(?:\.[\w-]+|\/))(?::(?<from>\d+)(?:-(?<to>\d+))?)?$/

export const citations = (text: string): readonly TCitation[] =>
  [...text.matchAll(/`([^`\n]+)`/g)].flatMap((match) => {
    const token = match[1] ?? ''
    const groups = PATH_TOKEN.exec(token)?.groups
    const path = groups?.path ?? ''
    if (!(path.includes('/') || path.includes('.'))) return []
    const to = groups?.to ?? groups?.from
    return [{ token, path, line: to === undefined ? undefined : Number(to) }]
  })

export const paragraphs = (text: string): number =>
  text
    .replace(/(^|\n)(`{3,}|~{3,})[\s\S]*?\n\2/g, '$1')
    .split(/\n\s*\n/)
    .filter((block) => block.trim() !== '').length

export const findingsFor =
  (probe: TPathProbe) =>
  (citation: TCitation): readonly TFinding[] => {
    const finding = (
      severity: TFinding['severity'],
      rule: string,
      message: string,
    ): TFinding => ({ token: citation.token, severity, rule, message })
    const { path, line } = citation
    if (probe.ignored(path))
      return [
        finding(
          'violation',
          'gitignored',
          'ignored content never reaches the agent or the issue reader; quote what matters or cite a committed source',
        ),
      ]
    if (!probe.exists(path))
      return [
        finding(
          'violation',
          'missing',
          'no such path in this working tree; verify it before citing it',
        ),
      ]
    if (!probe.tracked(path))
      return [
        finding(
          'violation',
          'untracked',
          'exists only on this machine; commit it or describe it without the path',
        ),
      ]
    const isFile = probe.isFile(path)
    const lines = isFile ? probe.lineCount(path) : 0
    return [
      ...(line !== undefined && isFile && line > lines
        ? [
            finding(
              'violation',
              'line-out-of-range',
              `the file has ${lines} lines`,
            ),
          ]
        : []),
      ...(isFile && probe.dirty(path)
        ? [
            finding(
              'warning',
              'uncommitted-changes',
              'line numbers may not match the revision a later reader sees',
            ),
          ]
        : []),
    ]
  }

export type TPromptReport = Readonly<{
  lines: readonly string[]
  violations: number
}>

export const reportPrompt =
  (probe: TPathProbe) =>
  (prompt: Readonly<{ label: string; text: string }>): TPromptReport => {
    const { label, text } = prompt
    const cited = citations(text)
    const findings = cited.flatMap(findingsFor(probe))
    const violations = findings.filter((one) => one.severity === 'violation')
    const blocks = paragraphs(text)
    const warnings = findings.length - violations.length + (blocks > 1 ? 1 : 0)
    return {
      lines: [
        ...findings.flatMap((one) => [
          `  ${label}: \`${one.token}\``,
          `      [${one.severity}: ${one.rule}] ${one.message}`,
        ]),
        ...(blocks > 1
          ? [
              `  ${label}: [warning: paragraphs] ${blocks} paragraphs; one is easier to paste into an issue, if it loses nothing`,
            ]
          : []),
        `check-prompt-citations: ${label} citations=${cited.length} violations=${violations.length} warnings=${warnings}`,
      ],
      violations: violations.length,
    }
  }

export type TCheckPromptDeps = Readonly<{
  probe: TPathProbe
  fileExists: (path: string) => boolean
  read: (path: string) => string
  readStdin: () => string
  out: (line: string) => unknown
  err: (line: string) => unknown
}>

export const main =
  (deps: TCheckPromptDeps) =>
  (argv: readonly string[]): number => {
    if (argv.length === 0) {
      deps.err(
        'usage: check-prompt-citations.ts <path>... | check-prompt-citations.ts -',
      )
      return 2
    }
    const missing = argv.filter((arg) => arg !== '-' && !deps.fileExists(arg))
    if (missing.length > 0) {
      deps.err(`error: no such file: ${missing.join(', ')}`)
      return 2
    }
    const reports = argv.map((arg) =>
      reportPrompt(deps.probe)(
        arg === '-'
          ? { label: 'stdin', text: deps.readStdin() }
          : { label: arg, text: deps.read(arg) },
      ),
    )
    reports
      .flatMap((report) => report.lines)
      .forEach((line) => {
        deps.out(line)
      })
    return reports.some((report) => report.violations > 0) ? 1 : 0
  }

/** Answers every probe question with git and the filesystem, under `root`. */
export const gitProbe = (root: string): TPathProbe => {
  const git = (args: readonly string[]): number =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8' }).status ?? 2
  const absolute = (path: string): string => join(root, path)
  return {
    ignored: (path) => git(['check-ignore', '-q', path]) === 0,
    exists: (path) => existsSync(absolute(path)),
    tracked: (path) => git(['ls-files', '--error-unmatch', path]) === 0,
    isFile: (path) => statSync(absolute(path)).isFile(),
    lineCount: (path) =>
      readFileSync(absolute(path), 'utf8').replace(/\n$/, '').split('\n')
        .length,
    dirty: (path) => git(['diff', '--quiet', 'HEAD', '--', path]) !== 0,
  }
}

/** The repository the command runs in: its git top level, else `cwd`. */
export const repositoryRoot = (cwd: string): string => {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd,
    encoding: 'utf8',
  })
  const root = top.status === 0 ? top.stdout.trim() : ''
  return root === '' ? cwd : root
}

export const liveDeps = (cwd: string): TCheckPromptDeps => ({
  probe: gitProbe(repositoryRoot(cwd)),
  fileExists: existsSync,
  read: (path) => readFileSync(path, 'utf8'),
  readStdin: () => readFileSync(0, 'utf8'),
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
})

if (import.meta.main)
  process.exitCode = main(liveDeps(process.cwd()))(process.argv.slice(2))
