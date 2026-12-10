import { CRUST_COMMANDS } from './command-names.ts'
import type { TCatalogueEntry } from './parse-catalogue.ts'
import type { TCatalogueRead } from './read-catalogue.ts'

export type TSuggestion = Readonly<{
  value: string
  label: string
  description?: string
}>
type TScan = Readonly<{
  tokens: readonly string[]
  start: number
  quote: string
  escaped: boolean
}>

const scanLine = (line: string) => {
  const scan = line.split('').reduce<TScan>(
    (state, char, index) => {
      if (state.escaped)
        return {
          tokens: state.tokens,
          start: state.start,
          quote: state.quote,
          escaped: false,
        }
      if (char === '\\' && state.quote !== "'")
        return {
          tokens: state.tokens,
          quote: state.quote,
          escaped: true,
          start: state.start < 0 ? index : state.start,
        }
      if (state.quote)
        return char === state.quote
          ? {
              tokens: state.tokens,
              start: state.start,
              escaped: state.escaped,
              quote: '',
            }
          : state
      if (char === '"' || char === "'")
        return {
          tokens: state.tokens,
          escaped: state.escaped,
          quote: char,
          start: state.start < 0 ? index : state.start,
        }
      if (/\s/.test(char))
        return state.start < 0
          ? state
          : {
              quote: state.quote,
              escaped: state.escaped,
              tokens: [...state.tokens, line.slice(state.start, index)],
              start: -1,
            }
      return state.start < 0
        ? {
            tokens: state.tokens,
            quote: state.quote,
            escaped: state.escaped,
            start: index,
          }
        : state
    },
    { tokens: [], start: -1, quote: '', escaped: false },
  )
  return {
    tokens: scan.tokens,
    head: scan.start < 0 ? line : line.slice(0, scan.start),
    word: scan.start < 0 ? '' : line.slice(scan.start),
    open: scan.quote !== '',
  }
}
const suggestEntries = (
  entries: readonly TCatalogueEntry[],
  head: string,
  partial: string,
  suffix: string,
): readonly TSuggestion[] =>
  entries
    .filter(({ name }) => name.startsWith(partial))
    .map(({ name, description }) => ({
      value: head + name + suffix,
      label: name,
      ...(description ? { description } : {}),
    }))

export const completeLine =
  (read: TCatalogueRead) =>
  (line: string): readonly TSuggestion[] => {
    if (read.status === 'error' && read.error === 'crust-not-found') return []
    const { tokens, head, word, open } = scanLine(line)
    if (open) return []
    if (tokens.length === 0) {
      const commands = CRUST_COMMANDS.filter(({ name }) =>
        name.startsWith(word),
      ).map(({ name, summary }) => ({
        value: `${head + name} `,
        label: name,
        description: summary,
      }))
      const lifecycles =
        read.status === 'ok'
          ? read.data.lifecycles
              .filter(
                ({ name }) =>
                  name.startsWith(word) &&
                  !CRUST_COMMANDS.some((command) => command.name === name),
              )
              .map(({ name, description }) => ({
                value: `${head}run --lifecycle ${name} `,
                label: name,
                description: description
                  ? `Lifecycle: ${description}`
                  : 'Lifecycle',
              }))
          : []
      return [...commands, ...lifecycles]
    }
    if (tokens[0] !== 'run' || read.status !== 'ok') return []
    const option = tokens.at(-1)
    if (option === '--lifecycle' || option === '-l')
      return suggestEntries(read.data.lifecycles, head, word, ' ')
    if (option === '--activities' || option === '-a') {
      const split = Math.max(word.lastIndexOf(','), word.lastIndexOf('+')) + 1
      return suggestEntries(
        read.data.activities,
        head + word.slice(0, split),
        word.slice(split),
        '',
      )
    }
    return []
  }
