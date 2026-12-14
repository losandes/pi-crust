export type TSimpleCommand = Readonly<{
  words: readonly string[]
  redirects: readonly string[]
}>

// Heredoc contents are literal scanner data, never shell input to execute.
const substitutionAt = (
  input: string,
  start: number,
): Readonly<{ end: number; raw: string; body?: string }> => {
  const header = input
    .slice(start)
    .match(
      /^\$\([ \t]*cat[ \t]+<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\([\w-]+)|([\w-]+))[ \t]*\n/,
    )
  if (header) {
    const delimiter = header[2] ?? header[3] ?? header[4] ?? header[5] ?? ''
    const stripTabs = header[1] === '-'
    const bodyStart = start + header[0].length
    let cursor = bodyStart
    while (cursor < input.length) {
      const newline = input.indexOf('\n', cursor)
      const endLine = newline < 0 ? input.length : newline
      const line = input.slice(cursor, endLine)
      if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) {
        const closing = input.slice(endLine).match(/^\n[ \t]*\)/)
        const end = closing ? endLine + closing[0].length : input.length
        const body = input
          .slice(bodyStart, cursor)
          .split('\n')
          .map((l) => (stripTabs ? l.replace(/^\t+/, '') : l))
          .join('\n')
          .replace(/\n+$/, '')
        const literal = header[5] === undefined || !/[$`\\]/.test(body)
        return {
          end,
          raw: input.slice(start, end),
          ...(closing && literal ? { body } : {}),
        }
      }
      cursor = endLine + 1
    }
    return { end: input.length, raw: input.slice(start) }
  }
  // Nested substitutions need local quote/depth state, but are never expanded.
  let depth = 1
  let quote = ''
  let escaped = false
  let cursor = start + 2
  for (; cursor < input.length; cursor++) {
    const c = input[cursor] ?? ''
    if (escaped) {
      escaped = false
      continue
    }
    if (c === '\\' && quote !== "'") {
      escaped = true
      continue
    }
    if (quote) {
      if (c === quote) quote = ''
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      continue
    }
    if (c === '(') depth++
    if (c === ')' && --depth === 0) {
      cursor++
      break
    }
  }
  return { end: cursor, raw: input.slice(start, cursor) }
}

// A local scanner retains other substitutions and tracks shell-word boundaries.
export const shellCommands = (
  input: string,
  allowPrompt = false,
): readonly TSimpleCommand[] => {
  let commands: readonly TSimpleCommand[] = []
  let words: readonly string[] = []
  let redirects: readonly string[] = []
  let word = ''
  let quote = ''
  let escaped = false
  let wordStart = 0
  let redirect = false
  let started = false
  const flushWord = () => {
    if (started) {
      if (redirect) redirects = [...redirects, word]
      else words = [...words, word]
      redirect = false
    }
    word = ''
    started = false
  }
  const flushCommand = () => {
    flushWord()
    const first = words.findIndex((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w))
    if (first >= 0)
      commands = [...commands, { words: words.slice(first), redirects }]
    words = []
    redirects = []
    redirect = false
  }
  for (let i = 0; i < input.length; i++) {
    const c = input[i] ?? ''
    if (!(started || escaped)) wordStart = i
    if (escaped) {
      word += c
      escaped = false
      started = true
      continue
    }
    if (c === '\\' && quote !== "'") {
      escaped = true
      continue
    }
    if (
      allowPrompt &&
      !quote &&
      !started &&
      words.length === 0 &&
      c === '$' &&
      input[i + 1] === ' '
    )
      continue
    if (c === '$' && input[i + 1] === '(' && quote !== "'") {
      const substitution = substitutionAt(input, i)
      const wholeQuoted =
        quote === '"' &&
        input.slice(wordStart, i) === '"' &&
        input[substitution.end] === '"' &&
        (substitution.end + 1 === input.length ||
          /[\s;&|()<>]/.test(input[substitution.end + 1] ?? ''))
      word +=
        wholeQuoted && substitution.body !== undefined
          ? substitution.body
          : substitution.raw
      i = substitution.end - 1
      started = true
      continue
    }
    if (quote) {
      if (c === quote) quote = ''
      else word += c
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      started = true
      continue
    }
    if (';&|()\n'.includes(c)) {
      flushCommand()
      continue
    }
    if (/\s/.test(c)) {
      flushWord()
      continue
    }
    if (c === '<' || c === '>') {
      if (/^\d+$/.test(word)) {
        word = ''
        started = false
      }
      flushWord()
      redirect = true
      while (input[i + 1] === c || input[i + 1] === '&') i++
      continue
    }
    word += c
    started = true
  }
  flushCommand()
  return commands
}
export const shownCommands = (
  text: string,
): Readonly<{
  blocks: readonly TSimpleCommand[]
  all: readonly TSimpleCommand[]
}> => {
  const blocks = [
    ...text.matchAll(
      /(?:^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n[ \t]*\1/g,
    ),
  ].flatMap((m) => shellCommands(m[2] ?? '', true))
  const inline = [
    ...text
      .replace(/(?:^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]*\1/g, '')
      .matchAll(/`([^`\n]+)`/g),
  ].flatMap((m) => shellCommands(m[1] ?? ''))
  return { blocks, all: [...blocks, ...inline] }
}
