import { posix } from 'node:path'
import { readGuidance, type TPassage } from './read-guidance'
import { readShell, type TShellCommand } from './read-shell'

export type TFlagSurface = Readonly<{
  kind: 'value' | 'switch'
  flag: string
  short?: string
  hidden?: true
  valueOptional?: true
}>
export type TCommandSurface = Readonly<{
  name: string
  args: Readonly<{
    spec: Readonly<
      Record<string, TFlagSurface | Readonly<{ kind: 'positional' }>>
    >
  }>
}>
export type TDocument = Readonly<{ path: string; text: string }>
export type TFinding = Readonly<{ document: string; line: number }> &
  (
    | Readonly<{ rule: 'unknown-command'; command: string }>
    | Readonly<{ rule: 'undocumented-flag'; command: string; flag: string }>
    | Readonly<{
        rule: 'undocumented-standalone-flag'
        flag: string
        consulted: readonly string[]
      }>
    | Readonly<{ rule: 'unreadable-shell'; reason: string }>
  )
export type TReport = Readonly<{
  documents: readonly string[]
  crustCommands: number
  standaloneFlags: number
  findings: readonly TFinding[]
}>
type TVerdict = Omit<TReport, 'documents'>
const CRUST_SPAN = /^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*crust(?:\s|$)/
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
const FLAG_SPAN = /^\[*--?[A-Za-z]/
const FLAG_WORD = /^--?[A-Za-z]/
const unbracket = (word: string) => word.replace(/^\[+|\]+$/g, '')
const flagName = (word: string) => word.split('=')[0] ?? ''
const crustWords = ({ words }: TShellCommand): readonly string[] => {
  const start = words.findIndex((word) => !ASSIGNMENT.test(word))
  const rest = words.slice(start < 0 ? words.length : start)
  return rest[0] === 'crust' ? rest.slice(1) : []
}
const isCrust = ({ words }: TShellCommand): boolean =>
  words.find((word) => !ASSIGNMENT.test(word)) === 'crust'
const flagsOf = (command: TCommandSurface): readonly TFlagSurface[] =>
  Object.values(command.args.spec).filter(
    (arg): arg is TFlagSurface => arg.kind !== 'positional',
  )
const documentsFlag =
  (name: string) =>
  (command: TCommandSurface): boolean =>
    flagsOf(command).some(
      (arg) => !arg.hidden && (arg.flag === name || arg.short === name),
    )
const empty: TVerdict = { crustCommands: 0, standaloneFlags: 0, findings: [] }
const combine = (left: TVerdict, right: TVerdict): TVerdict => ({
  crustCommands: left.crustCommands + right.crustCommands,
  standaloneFlags: left.standaloneFlags + right.standaloneFlags,
  findings: [...left.findings, ...right.findings],
})

export const findDisagreements =
  (commands: readonly TCommandSurface[]) =>
  (documents: readonly TDocument[]): TReport => {
    const guidance = documents.map((document) => ({
      ...document,
      guidance: readGuidance(document.text),
    }))
    const routes = guidance
      .filter((document) => posix.basename(document.path) === 'SKILL.md')
      .flatMap((document) =>
        document.guidance.rows.flatMap((row) => {
          const names = document.guidance.spans
            .filter((span) => span.line === row.line)
            .flatMap((span) => {
              const shell = readShell(span.text)
              return shell.status === 'error'
                ? []
                : shell.data.filter(isCrust).flatMap((command) => {
                    const name = crustWords(command)[0]
                    return name !== undefined &&
                      commands.some((entry) => entry.name === name)
                      ? [name]
                      : []
                  })
            })
          return row.links.map((link) => ({
            path: posix
              .resolve('/', posix.dirname(document.path), link)
              .slice(1),
            names,
          }))
        }),
      )
    const results = guidance
      .map((document): TVerdict => {
        const routed = routes
          .filter((route) => route.path === document.path)
          .flatMap((route) => route.names)
        const consulted =
          routed.length === 0
            ? commands
            : commands.filter((command) => routed.includes(command.name))
        const standalone = (
          word: string,
          line: number,
        ): readonly TFinding[] => {
          const flag = flagName(word)
          return consulted.some(documentsFlag(flag))
            ? []
            : [
                {
                  document: document.path,
                  line,
                  rule: 'undocumented-standalone-flag',
                  flag,
                  consulted: consulted.map((command) => command.name),
                },
              ]
        }
        const judge = (
          shell: TShellCommand,
          line: number,
        ): readonly TFinding[] => {
          const [name, ...words] = crustWords(shell)
          if (name === undefined) return []
          if (/^[<[]/.test(name))
            return words
              .map(unbracket)
              .filter((word) => FLAG_WORD.test(word))
              .flatMap((word) => standalone(word, line))
          const command = commands.find((entry) => entry.name === name)
          if (command === undefined)
            return [
              {
                document: document.path,
                line,
                rule: 'unknown-command',
                command: name,
              },
            ]
          const read = (index: number): readonly TFinding[] => {
            const raw = words[index]
            if (raw === undefined) return []
            const word = unbracket(raw)
            if (word === '--') return []
            if (!word.startsWith('-')) return read(index + 1)
            const flag = flagName(word)
            const definition = flagsOf(command).find(
              (arg) => arg.flag === flag || arg.short === flag,
            )
            const finding: readonly TFinding[] =
              definition === undefined || definition.hidden
                ? [
                    {
                      document: document.path,
                      line,
                      rule: 'undocumented-flag',
                      command: name,
                      flag,
                    },
                  ]
                : []
            const next = words[index + 1]
            const consumes =
              definition?.kind === 'value' &&
              !word.includes('=') &&
              !(
                definition.valueOptional &&
                (next === undefined || next.startsWith('-'))
              )
            return [...finding, ...read(index + (consumes ? 2 : 1))]
          }
          return read(0)
        }
        const passage = (part: TPassage, onlyFlags: boolean): TVerdict => {
          const shell = readShell(part.text)
          if (shell.status === 'error')
            return {
              ...empty,
              findings: [
                {
                  document: document.path,
                  line: part.line + shell.error.line,
                  rule: 'unreadable-shell',
                  reason: shell.error.reason,
                },
              ],
            }
          if (onlyFlags) {
            const flags = shell.data.flatMap((command) =>
              command.words
                .map(unbracket)
                .filter((word) => FLAG_WORD.test(word))
                .map((word) => ({ word, line: part.line + command.line })),
            )
            return {
              ...empty,
              standaloneFlags: flags.length,
              findings: flags.flatMap(({ word, line }) =>
                standalone(word, line),
              ),
            }
          }
          const crust = shell.data.filter(isCrust)
          return {
            ...empty,
            crustCommands: crust.length,
            findings: crust.flatMap((command) =>
              judge(command, part.line + command.line),
            ),
          }
        }
        const parts = [
          ...document.guidance.shellBlocks.map((part) => ({
            part,
            onlyFlags: false,
          })),
          ...document.guidance.spans
            .filter(
              (part) =>
                CRUST_SPAN.test(part.text) ||
                (routed.length > 0 && FLAG_SPAN.test(part.text)),
            )
            .map((part) => ({ part, onlyFlags: FLAG_SPAN.test(part.text) })),
        ].toSorted((a, b) => a.part.line - b.part.line)
        const result = parts
          .map(({ part, onlyFlags }) => passage(part, onlyFlags))
          .reduce(combine, empty)
        return {
          ...result,
          findings: result.findings.toSorted((a, b) => a.line - b.line),
        }
      })
      .reduce(combine, empty)
    return { documents: documents.map((document) => document.path), ...results }
  }

export const describeFinding = (finding: TFinding): string => {
  const location = `${finding.document}:${finding.line}: `
  switch (finding.rule) {
    case 'unknown-command':
      return `${location}\`crust ${finding.command}\` is not a crust command`
    case 'undocumented-flag':
      return `${location}\`crust ${finding.command}\` is shown with \`${finding.flag}\`, which \`crust help ${finding.command}\` does not list`
    case 'undocumented-standalone-flag':
      return `${location}\`${finding.flag}\` is shown without a command, and \`crust help\` does not list it for any of: ${finding.consulted.join(', ')}`
    case 'unreadable-shell':
      return `${location}cannot read this shell text: ${finding.reason}`
  }
}
