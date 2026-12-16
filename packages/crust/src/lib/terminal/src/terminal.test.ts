import { expect, test } from 'bun:test'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '@polyn/pi-crust-core/testing'
import {
  box,
  clip,
  KIND_COLOR,
  MAX_LINE,
  paint,
  plain,
  type TStyle,
  writeLine,
} from './terminal'

for (const { name, text, limit, expected } of [
  {
    name: 'runs of spaces, tabs and newlines',
    text: '  one\t\t two\n\nthree  ',
    limit: 20,
    expected: 'one two three',
  },
  { name: 'text below the limit', text: 'short', limit: 6, expected: 'short' },
  { name: 'text at the limit', text: 'exact', limit: 5, expected: 'exact' },
  {
    name: 'text above the limit',
    text: 'longer text',
    limit: 6,
    expected: 'longe…',
  },
]) {
  test(
    [
      `given ${name}`,
      'when clipping a terminal line',
      'it should collapse whitespace and shorten only text exceeding the limit',
    ].join(', '),
    () => {
      // given
      const input = text

      // when
      const actual = clip(input, limit)

      // then
      expect(actual).toBe(expected)
      expect(actual.length).toBeLessThanOrEqual(limit)
    },
  )
}

test(
  [
    'given text longer than the default line limit',
    'when clipping without an explicit limit',
    'it should shorten to MAX_LINE characters ending with an ellipsis',
  ].join(', '),
  () => {
    // given
    const text = 'x'.repeat(MAX_LINE + 1)

    // when
    const actual = clip(text)

    // then
    expect(actual).toBe(`${'x'.repeat(MAX_LINE - 1)}…`)
    expect(actual).toHaveLength(MAX_LINE)
  },
)

for (const styles of [[], ['bold', 'cyan']] satisfies TStyle[][]) {
  test(
    [
      `given text with styles ${JSON.stringify(styles)}`,
      'when painting and removing styles',
      'it should preserve the text and leave unstyled text unchanged',
    ].join(', '),
    () => {
      // given
      const text = 'terminal text'

      // when
      const actual = paint(text, ...styles)

      // then
      expect(plain(actual)).toBe(text)
      if (styles.length === 0) expect(actual).toBe(text)
    },
  )
}

for (const { name, title, rows } of [
  {
    name: 'a title longer than every row',
    title: 'A longer title',
    rows: ['one', 'two'],
  },
  {
    name: 'a row longer than the title',
    title: 'Done',
    rows: ['A considerably longer row', 'short'],
  },
]) {
  test(
    [
      `given ${name}`,
      'when drawing a styled box',
      'it should frame rows in order with the same visible width on every line',
    ].join(', '),
    () => {
      // given
      const styledTitle = paint(title, 'bold')
      const styledRows = rows.map((row) => paint(row, 'cyan'))

      // when
      const actual = box(styledTitle, styledRows, 'green')
      const lines = actual.split('\n').map(plain)

      // then
      expect(lines).toHaveLength(rows.length + 2)
      expect(new Set(lines.map((line) => line.length)).size).toBe(1)
      expect(lines[0]).toMatch(/^╭.*╮$/)
      expect(lines[0]).toContain(title)
      expect(lines.at(-1)).toMatch(/^╰─+╯$/)
      expect(
        lines.slice(1, -1).map((line) => line.slice(1, -1).trim()),
      ).toEqual(rows)
      expect(lines.slice(1, -1).every((line) => /^│.*│$/.test(line))).toBe(true)
    },
  )
}

test(
  [
    'given engineer, agent and code activity kinds',
    'when selecting their terminal styles',
    'it should give each kind a different style',
  ].join(', '),
  () => {
    // given
    const kinds = ['engineer', 'agent', 'code'] as const

    // when
    const actual = kinds.map((kind) => KIND_COLOR[kind])

    // then
    expect(actual.every((style) => typeof style === 'string')).toBe(true)
    expect(new Set(actual).size).toBe(kinds.length)
  },
)

test(
  [
    'given a terminal line',
    'when writing it to standard output',
    'it should append exactly one newline',
  ].join(', '),
  () => {
    // given
    const text = 'a terminal line'
    silenceTerminal()
    try {
      // when
      writeLine(text)

      // then
      expect(terminalOutput()).toBe(`${text}\n`)
    } finally {
      restoreTerminal()
    }
  },
)
