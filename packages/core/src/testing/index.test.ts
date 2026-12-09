import { expect, test } from 'bun:test'
import {
  restoreTerminal,
  SKIP_INTEGRATION,
  silenceTerminal,
  terminalOutput,
} from './index'

test(
  [
    'given the public testing entry',
    'when capturing a terminal write',
    'it should expose the captured bytes and integration switch',
  ].join(', '),
  () => {
    // given
    const text = 'x'
    try {
      // when
      silenceTerminal()
      process.stdout.write(text)

      // then
      expect(terminalOutput()).toBe(text)
      expect(typeof SKIP_INTEGRATION).toBe('boolean')
    } finally {
      restoreTerminal()
    }
  },
)
