import { expect, test } from 'bun:test'
import { configurationFixture } from '../../testing/definition-fixture.test'
import { runDefinition } from '../../testing/run-command'
import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '../../testing/terminal-capture'
import command from './index'

for (const invalid of [false, true])
  test(
    [
      `given config input valid=${!invalid}`,
      'when rendered',
      'it should show provenance or the file diagnostic',
    ].join(', '),
    async () => {
      // given
      using f = configurationFixture()
      silenceTerminal()
      try {
        // when
        const result = await runDefinition(
          command,
          f.ports,
        )(['--config', invalid ? `${f.config}-absent` : f.config])
        // then
        expect(result.code).toBe(invalid ? 1 : 0)
        expect(terminalOutput()).toContain(
          invalid ? 'absent' : 'defaults.data_dir',
        )
      } finally {
        restoreTerminal()
      }
    },
  )
