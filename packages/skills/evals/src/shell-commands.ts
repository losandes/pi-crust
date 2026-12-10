export type TSimpleCommand = Readonly<{
  words: readonly string[]
  redirects: readonly string[]
}>

// A local scanner retains command substitutions as one shell word, including quoted heredocs.
export const shellCommands = (input: string): readonly TSimpleCommand[] => {
  let commands: readonly TSimpleCommand[] = []
  let words: readonly string[] = []
  let redirects: readonly string[] = []
  let word = ''
  let quote = ''
  let escaped = false
  let depth = 0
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
    if (depth) {
      word += c
      if (c === '(') depth++
      if (c === ')') depth--
      continue
    }
    if (c === '$' && input[i + 1] === '(' && quote !== "'") {
      word += '$('
      depth = 1
      i++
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
  ].flatMap((m) => shellCommands((m[2] ?? '').replace(/^\s*\$ /gm, '')))
  const inline = [
    ...text
      .replace(/(?:^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]*\1/g, '')
      .matchAll(/`([^`\n]+)`/g),
  ].flatMap((m) => shellCommands(m[1] ?? ''))
  return { blocks, all: [...blocks, ...inline] }
}
