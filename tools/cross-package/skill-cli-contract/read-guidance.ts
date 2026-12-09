export type TPassage = Readonly<{ line: number; text: string }>
export type TTableRow = Readonly<{ line: number; links: readonly string[] }>
export type TGuidance = Readonly<{
  shellBlocks: readonly TPassage[]
  spans: readonly TPassage[]
  rows: readonly TTableRow[]
}>
type TFence = Readonly<{
  marker: string
  length: number
  indent: number
  shell: boolean
  line: number
  content: readonly string[]
}>
type TState = TGuidance & Readonly<{ fence?: TFence }>
const shellLanguages = ['', 'sh', 'bash', 'shell', 'zsh']

const inlineSpans = (text: string, line: number): readonly TPassage[] => {
  const runs = [...text.matchAll(/`+/g)]
  const read = (index: number): readonly TPassage[] => {
    const start = runs[index]
    if (start === undefined) return []
    const endIndex = runs.findIndex(
      (run, i) => i > index && run[0].length === start[0].length,
    )
    const end = runs[endIndex]
    return end === undefined
      ? read(index + 1)
      : [
          {
            line,
            text: text.slice(start.index + start[0].length, end.index).trim(),
          },
          ...read(endIndex + 1),
        ]
  }
  return read(0)
}
const blocks = (state: TState): readonly TPassage[] =>
  state.fence?.shell
    ? [
        ...state.shellBlocks,
        { line: state.fence.line, text: state.fence.content.join('\n') },
      ]
    : state.shellBlocks

export const readGuidance = (markdown: string): TGuidance => {
  const result = markdown.split('\n').reduce<TState>(
    (state, text, index) => {
      if (state.fence !== undefined) {
        const closing = text.match(/^\s*(`+|~+)\s*$/) ?? undefined
        if (
          closing !== undefined &&
          closing[1]?.[0] === state.fence.marker &&
          closing[1].length >= state.fence.length
        )
          return {
            shellBlocks: blocks(state),
            spans: state.spans,
            rows: state.rows,
          }
        const indent = text.match(/^\s*/)?.[0].length ?? 0
        return {
          shellBlocks: state.shellBlocks,
          spans: state.spans,
          rows: state.rows,
          fence: {
            ...state.fence,
            content: [
              ...state.fence.content,
              text.slice(Math.min(indent, state.fence.indent)),
            ],
          },
        }
      }
      const opening = text.match(/^(\s*)(`{3,}|~{3,})(.*)$/) ?? undefined
      if (opening !== undefined) {
        const marker = opening[2] ?? ''
        const language =
          (opening[3] ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? ''
        return {
          shellBlocks: state.shellBlocks,
          spans: state.spans,
          rows: state.rows,
          fence: {
            marker: marker[0] ?? '',
            length: marker.length,
            indent: opening[1]?.length ?? 0,
            shell: shellLanguages.includes(language),
            line: index + 2,
            content: [],
          },
        }
      }
      const links = text.trimStart().startsWith('|')
        ? [...text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)].flatMap((match) => {
            const target = (match[1] ?? '').split('#')[0] ?? ''
            return target.endsWith('.md') && !target.includes('://')
              ? [target]
              : []
          })
        : []
      return {
        shellBlocks: state.shellBlocks,
        spans: [...state.spans, ...inlineSpans(text, index + 1)],
        rows:
          links.length === 0
            ? state.rows
            : [...state.rows, { line: index + 1, links }],
      }
    },
    { shellBlocks: [], spans: [], rows: [] },
  )
  return { shellBlocks: blocks(result), spans: result.spans, rows: result.rows }
}
