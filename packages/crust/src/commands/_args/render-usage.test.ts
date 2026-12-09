import { expect, test } from 'bun:test'
import { z } from 'zod'
import run from '../run'
import { defineArgs } from './arg-specs'
import { renderEntry, renderUsage } from './render-usage'

test(
  [
    'given an explicit syntax',
    'when rendering usage and help',
    'it should print that syntax verbatim',
  ].join(', '),
  () => {
    // given
    const explicit = { ...command, usage: '<id> [<text> | --file <path>]' }
    // when
    const usage = renderUsage(explicit)
    const entry = renderEntry(explicit)
    // then
    expect(usage).toBe('usage: crust sample <id> [<text> | --file <path>]')
    expect(entry).toContain('  crust sample <id> [<text> | --file <path>]')
  },
)

const command = {
  name: 'sample',
  group: 'running work',
  repository: true,
  summary: 'perform the work',
  examples: ['crust sample abc'],
  env: [{ name: 'SAMPLE', detail: 'a setting' }],
  args: defineArgs({
    id: {
      kind: 'positional',
      usage: '<id>',
      description: 'the identifier',
      schema: z.string(),
    },
    text: {
      kind: 'positional',
      usage: '<text>',
      description: 'optional text',
      schema: z.string().optional(),
    },
    required: {
      kind: 'value',
      flag: '--required',
      short: '-q',
      usage: '--required <value>',
      description: 'required value',
      schema: z.string(),
    },
    switch: {
      kind: 'switch',
      flag: '--switch',
      short: '-s',
      usage: '--switch',
      description: 'turn it on',
      schema: z.boolean().default(false),
    },
    hidden: {
      kind: 'value',
      flag: '--internal',
      usage: '--internal <value>',
      description: 'internal detail',
      schema: z.string().optional(),
      hidden: true,
    },
  }),
} as const
test(
  [
    'given required and optional argument schemas',
    'when usage is rendered',
    'it should derive their order and brackets from the definition',
  ].join(', '),
  () => {
    // given — the definition or table above supplies the input
    // when
    const actual = renderUsage(command)
    // then
    expect(actual).toBe(
      'usage: crust sample <id> [<text>] --required <value> [--switch]',
    )
  },
)
test(
  [
    'given a command with arguments and documentation',
    'when its entry is rendered',
    'it should show descriptions and aliases alongside generated usage',
  ].join(', '),
  () => {
    // given — the definition or table above supplies the input
    // when
    const actual = renderEntry(command).join('\n')
    // then
    for (const text of [
      'sample',
      'perform the work',
      renderUsage(command).replace('usage: ', ''),
      'arguments:',
      '<id>',
      'the identifier',
      'optional text',
      'flags:',
      '--required <value> (-q)',
      '--switch (-s)',
      'turn it on',
      'env:',
      'SAMPLE',
      'a setting',
      'examples:',
      'crust sample abc',
    ])
      expect(actual).toContain(text)
  },
)
test(
  [
    'given a command with no arguments or extra documentation',
    'when its entry is rendered',
    'it should render only its name summary and usage',
  ].join(', '),
  () => {
    // given
    const minimal = { ...command, args: defineArgs({}), examples: [], env: [] }
    // when
    const actual = renderEntry(minimal)
    // then
    expect(actual).toHaveLength(4)
    expect(actual[2]).toBe('  perform the work')
    expect(actual[3]).toBe('  crust sample')
  },
)

test(
  [
    'given the run command short forms',
    'when its entry is generated',
    'it should show every short spelling beside its long argument',
  ].join(', '),
  () => {
    // given
    const flags = Object.values(run.args.spec).filter(
      (arg) => arg.kind !== 'positional',
    )
    // when
    const entry = renderEntry(run).join('\n')
    // then
    for (const arg of flags)
      if (arg.short !== undefined && !arg.hidden)
        expect(entry).toContain(`${arg.usage} (${arg.short})`)
  },
)
