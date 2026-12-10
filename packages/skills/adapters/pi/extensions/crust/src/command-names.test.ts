import { expect, test } from 'bun:test'
import { CRUST_COMMANDS } from './command-names.ts'

test(
  [
    'given the adapter command names',
    'when inspecting their public shape',
    'it should carry unique names and nonempty summaries',
  ].join(', '),
  () => {
    // given
    // when
    const names = CRUST_COMMANDS.map(({ name }) => name)
    // then
    expect(new Set(names).size).toBe(names.length)
    expect(
      CRUST_COMMANDS.every(
        ({ name, summary }) => !name.startsWith('-') && summary.length > 0,
      ),
    ).toBe(true)
  },
)
