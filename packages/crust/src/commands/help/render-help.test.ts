import { expect, test } from 'bun:test'
import { COMMANDS } from '..'
import { renderUsage } from '../_args/render-usage'
import type { TCatalogue } from '../_use-cases/catalogue'
import { renderCatalogue } from '../_use-cases/catalogue'

const recipeDoc = (name: string) =>
  COMMANDS.find((command) => command.name === name)

import { renderHelp } from './render-help'

for (const name of ['gh-issue', 'ship', 'ship-plan', 'ship-outcome']) {
  test(
    [
      `given help for ${name}`,
      'when rendered',
      'it should show its usage and runnable examples',
    ].join(', '),
    () => {
      // given
      const topic = recipeDoc(name)
      // when
      const actual = renderHelp({
        commands: COMMANDS,
        catalogue: undefined,
        catalogueNote: undefined,
        topic,
      })
      // then
      expect(actual).toContain(
        renderUsage(
          recipeDoc(name) ?? (COMMANDS[0] as NonNullable<(typeof COMMANDS)[0]>),
        ).replace('usage: ', ''),
      )
      expect(actual).toContain(`crust ${name} "add a /health endpoint"`)
      expect(actual).toContain(`crust ${name} --import '#212'`)
      expect(actual).toContain('--import <source>')
      expect(actual).toContain('--file <path>')
      expect(actual).toContain(
        `crust ${name} --file requests/health.md --name "health endpoint"`,
      )
    },
  )
}

test(
  [
    'given init help',
    'when rendered',
    'it should explain unattended and skipped setup',
  ].join(', '),
  () => {
    // given
    // when
    const actual = renderHelp({
      commands: COMMANDS,
      catalogue: undefined,
      catalogueNote: undefined,
      topic: recipeDoc('init'),
    })
    // then
    expect(actual).toContain('crust init [--yes] [--refresh]')
    expect(actual).toContain('--yes')
    expect(actual).toContain(
      'first machine-level setup takes the defaults without asking: $HOME/.pi-crust, or the directory CRUST_MACHINE_CONFIG names, with the examples copied; required when no terminal is attached',
    )
    expect(actual).toContain('CRUST_SKIP_MACHINE_CONFIG')
    expect(actual).toContain(
      'true or 1 leaves the machine level alone and asks nothing; false, 0 or unset allows setup; any other value stops crust init',
    )
    expect(actual).toContain('crust init --yes')
    expect(actual).not.toContain('--update')
  },
)

const FABRICATED_CATALOGUE: TCatalogue = {
  lifecycles: [{ name: 'sdlc', detail: 'the whole lifecycle' }],
  planners: [{ name: 'operator', detail: 'chooses the chain and runs it' }],
  activities: [{ name: 'build', detail: 'write the code' }],
  terminal: [{ name: 'gh-pull-request', detail: 'open the PR' }],
}

test(
  [
    'given render-help::renderHelp',
    'when a catalogue is present and no topic is named',
    "it should contain renderCatalogue's own output verbatim",
  ].join(', '),
  () => {
    // given
    const view = {
      catalogue: FABRICATED_CATALOGUE,
      catalogueNote: undefined,
      topic: undefined,
    }

    // when
    const actual = renderHelp({ ...view, commands: COMMANDS })

    // then
    expect(actual).toContain(renderCatalogue(FABRICATED_CATALOGUE))
    expect(actual).toContain('crust run "<prompt>" --lifecycle <name>')
    expect(actual).toContain('crust run "<prompt>" --activities a,b,c')
    expect(actual).toContain('crust <name> "<prompt>"')
  },
)

test(
  [
    'given render-help::renderHelp',
    'when no topic is named',
    'it should mention every documented recipe and close with the narrowing hint',
  ].join(', '),
  () => {
    // given
    const view = {
      catalogue: FABRICATED_CATALOGUE,
      catalogueNote: undefined,
      topic: undefined,
    }

    // when
    const actual = renderHelp({ ...view, commands: COMMANDS })

    // then
    expect(actual).toContain('run')
    expect(actual).toContain('observe')
    expect(actual).toContain('crust help <recipe> narrows this to one recipe.')
  },
)

test(
  [
    'given render-help::renderHelp',
    'when a topic is named',
    "it should print only that recipe's entry",
  ].join(', '),
  () => {
    // given
    const run = recipeDoc('run')
    const view = { catalogue: undefined, catalogueNote: undefined, topic: run }

    // when
    const actual = renderHelp({ ...view, commands: COMMANDS })

    // then
    expect(actual).toContain('--lifecycle')
    expect(actual).not.toContain('--overwrite')
    expect(actual).not.toContain(
      'crust help <recipe> narrows this to one recipe.',
    )
  },
)

test(
  [
    'given render-help::renderHelp',
    'when the catalogue could not be read',
    'it should still render the recipe reference, with the note in place of the catalogue',
  ].join(', '),
  () => {
    // given
    const view = {
      catalogue: undefined,
      catalogueNote: 'ENOENT: no such file or directory',
      topic: undefined,
    }

    // when
    const actual = renderHelp({ ...view, commands: COMMANDS })

    // then
    expect(actual).toContain('ENOENT: no such file or directory')
    expect(actual).toContain('run')
  },
)

test(
  [
    'given the shared decision command reference',
    'when full help is rendered',
    'it should retain all three verbs and both path overrides',
  ].join(', '),
  () => {
    // given
    const view = {
      commands: COMMANDS,
      catalogue: FABRICATED_CATALOGUE,
      catalogueNote: undefined,
      topic: undefined,
    }
    // when
    const actual = renderHelp(view)
    // then
    for (const text of [
      'approve',
      'reject',
      'answer',
      'CRUST_DB',
      'CRUST_CONFIG',
    ])
      expect(actual).toContain(text)
  },
)
