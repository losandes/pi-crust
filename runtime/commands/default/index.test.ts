import { expect, test } from 'bun:test'
import { runDefinition } from '../../testing/run-command'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../testing/terminal-capture'
import { COMMANDS } from '..'
import command from './index'

test(
  [
    'given the default definition',
    'when an undeclared flag is supplied',
    'it should refuse before running the handler',
  ].join(', '),
  async () => {
    // given — the table or definition supplies the input
    // when
    const actual = await runDefinition(command)(['--zz-not-a-flag'])
    // then
    expect(actual.code).toBe(2)
    expect(actual.warned[0]).toContain('--zz-not-a-flag')
  },
)
test(
  [
    'given a registry',
    'when default runs',
    'it should list those commands',
  ].join(', '),
  async () => {
    // given
    silenceTerminal()
    try {
      // when
      const actual = await runDefinition(command, { commands: COMMANDS })([])
      // then
      expect(actual.code).toBe(0)
      expect(terminalOutput()).toContain('set pi-crust up in this repository')
    } finally {
      restoreTerminal()
    }
  },
)
