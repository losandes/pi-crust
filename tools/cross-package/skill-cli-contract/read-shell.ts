import type { TSettlement } from '@polyn/pi-crust-core/typedefs'

export type TShellCommand = Readonly<{ words: readonly string[]; line: number }>
export type TShellFault = Readonly<{ line: number; reason: string }>
type TCommand = TShellCommand & Readonly<{ offset: number }>
type TPart = Readonly<{
  index: number
  text: string
  commands: readonly TCommand[]
}>
type THeredoc = Readonly<{ delimiter: string; tabs: boolean; line: number }>
type TScan = Readonly<{
  index: number
  words: readonly string[]
  start: number
  commands: readonly TCommand[]
  pending: readonly THeredoc[]
  depth: number
}>
type TResult<T> = TSettlement<T, TShellFault>

export const readShell = (
  text: string,
): TSettlement<readonly TShellCommand[], TShellFault> => {
  const lineAt = (index: number) => text.slice(0, index).split('\n').length - 1
  const fault = (index: number, reason: string): TResult<never> => ({
    status: 'error',
    error: { line: lineAt(index), reason },
  })
  const finish = (state: TScan): readonly TCommand[] =>
    state.words.length === 0
      ? state.commands
      : [
          ...state.commands,
          {
            words: state.words,
            line: lineAt(state.start),
            offset: state.start,
          },
        ]
  const skipBodies = (
    index: number,
    pending: readonly THeredoc[],
  ): TResult<number> => {
    const [head, ...tail] = pending
    if (head === undefined) return { status: 'ok', data: index }
    const seek = (cursor: number): TResult<number> => {
      if (cursor >= text.length)
        return {
          status: 'error',
          error: {
            line: head.line,
            reason: `unclosed heredoc ${head.delimiter}`,
          },
        }
      const newline = text.indexOf('\n', cursor)
      const end = newline < 0 ? text.length : newline
      const raw = text.slice(cursor, end)
      const line = head.tabs ? raw.replace(/^\t+/, '') : raw
      return line === head.delimiter
        ? skipBodies(newline < 0 ? end : end + 1, tail)
        : seek(newline < 0 ? end : end + 1)
    }
    return seek(index)
  }
  const substitution = (index: number): TResult<TPart> => {
    const result = scan(
      {
        index: index + 2,
        words: [],
        start: index + 2,
        commands: [],
        pending: [],
        depth: 0,
      },
      index,
    )
    return result.status === 'error'
      ? result
      : {
          status: 'ok',
          data: { ...result.data, text: text.slice(index, result.data.index) },
        }
  }
  const quoted = (index: number): TResult<TPart> => {
    const quote = text[index]
    const read = (state: TPart): TResult<TPart> => {
      const char = text[state.index]
      if (char === undefined)
        return fault(
          index,
          quote === "'" ? 'unclosed single quote' : 'unclosed double quote',
        )
      if (char === quote)
        return { status: 'ok', data: { ...state, index: state.index + 1 } }
      if (quote === '"' && char === '\\' && state.index + 1 < text.length)
        return read({
          ...state,
          index: state.index + 2,
          text: state.text + text[state.index + 1],
        })
      if (quote === '"' && text.startsWith('$(', state.index)) {
        const sub = substitution(state.index)
        return sub.status === 'error'
          ? sub
          : read({
              index: sub.data.index,
              text: state.text + sub.data.text,
              commands: [...state.commands, ...sub.data.commands],
            })
      }
      return read({ ...state, index: state.index + 1, text: state.text + char })
    }
    return read({ index: index + 1, text: '', commands: [] })
  }
  const word = (index: number): TResult<TPart> => {
    const read = (state: TPart): TResult<TPart> => {
      const char = text[state.index]
      if (
        char === undefined ||
        /[ \t\n;&|()]/.test(char) ||
        (text.startsWith('<<', state.index) &&
          !text.startsWith('<<<', state.index))
      )
        return { status: 'ok', data: state }
      if (char === "'" || char === '"' || text.startsWith('$(', state.index)) {
        const part =
          char === '$' ? substitution(state.index) : quoted(state.index)
        return part.status === 'error'
          ? part
          : read({
              index: part.data.index,
              text: state.text + part.data.text,
              commands: [...state.commands, ...part.data.commands],
            })
      }
      if (char === '\\' && state.index + 1 < text.length) {
        const next = text[state.index + 1]
        return read({
          ...state,
          index: state.index + 2,
          text: state.text + (next === '\n' ? '' : next),
        })
      }
      // A here-string is ordinary text, not a heredoc starting at its second '<'.
      const ordinary = text.startsWith('<<<', state.index) ? '<<<' : char
      return read({
        ...state,
        index: state.index + ordinary.length,
        text: state.text + ordinary,
      })
    }
    return read({ index, text: '', commands: [] })
  }
  const scan = (state: TScan, opening?: number): TResult<TPart> => {
    const char = text[state.index]
    if (char === undefined) {
      if (state.pending.length > 0) {
        const bodies = skipBodies(text.length, state.pending)
        if (bodies.status === 'error') return bodies
      }
      return opening === undefined
        ? {
            status: 'ok',
            data: { index: state.index, text: '', commands: finish(state) },
          }
        : fault(opening, 'unclosed $( substitution')
    }
    if (char === ')' && opening !== undefined && state.depth === 0)
      return {
        status: 'ok',
        data: { index: state.index + 1, text: '', commands: finish(state) },
      }
    if (char === ' ' || char === '\t')
      return scan({ ...state, index: state.index + 1 }, opening)
    if (char === '#') {
      const newline = text.indexOf('\n', state.index)
      return scan(
        { ...state, index: newline < 0 ? text.length : newline },
        opening,
      )
    }
    if (
      text.startsWith('<<', state.index) &&
      !text.startsWith('<<<', state.index)
    ) {
      const tabs = text[state.index + 2] === '-'
      const after = state.index + (tabs ? 3 : 2)
      const spaces = text.slice(after).match(/^[ \t]*/)?.[0].length ?? 0
      const delimiter = word(after + spaces)
      if (delimiter.status === 'error') return delimiter
      return scan(
        {
          ...state,
          index: delimiter.data.index,
          pending: [
            ...state.pending,
            { delimiter: delimiter.data.text, tabs, line: lineAt(state.index) },
          ],
        },
        opening,
      )
    }
    if (/[\n;&|()]/.test(char)) {
      const bodies =
        char === '\n'
          ? skipBodies(state.index + 1, state.pending)
          : { status: 'ok' as const, data: state.index + 1 }
      if (bodies.status === 'error') return bodies
      return scan(
        {
          ...state,
          index: bodies.data,
          words: [],
          commands: finish(state),
          pending: char === '\n' ? [] : state.pending,
          depth: state.depth + (char === '(' ? 1 : char === ')' ? -1 : 0),
        },
        opening,
      )
    }
    if (text.startsWith('\\\n', state.index))
      return scan({ ...state, index: state.index + 2 }, opening)
    const part = word(state.index)
    if (part.status === 'error') return part
    return scan(
      {
        ...state,
        index: part.data.index,
        start: state.words.length === 0 ? state.index : state.start,
        words: [...state.words, part.data.text],
        commands: [...state.commands, ...part.data.commands],
      },
      opening,
    )
  }
  const result = scan({
    index: 0,
    words: [],
    start: 0,
    commands: [],
    pending: [],
    depth: 0,
  })
  return result.status === 'error'
    ? result
    : {
        status: 'ok',
        data: result.data.commands
          .toSorted((a, b) => a.offset - b.offset)
          .map(({ words, line }) => ({ words, line })),
      }
}
