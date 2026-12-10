import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { loadScenarios } from './scenario'

test(
  [
    'given all canned command responses',
    'when reading human reports and trace listings',
    'it should preserve each command output contract',
  ].join(', '),
  () => {
    // given
    const loaded = loadScenarios(join(import.meta.dirname, '../scenarios'))
    if (loaded.status !== 'ok') throw loaded.error
    // biome-ignore lint/suspicious/noControlCharactersInRegex: The renderer's ANSI escape sequence is the boundary data being decoded.
    const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '')
    // when
    const responses = loaded.data.flatMap((s) => s.given.responses)
    // then
    for (const response of responses) {
      if (response.command.startsWith('crust report ')) {
        expect(plain(response.stdout)).toMatch(
          /resume from: build\n {2}crust ship "add rate limiting" --run-id 5e7c0a12 --resume\n$/,
        )
        expect(plain(response.stdout)).toStartWith('╭─ run ')
        expect(response.exit).toBe(
          plain(response.stdout).includes('status: stopped') ? 5 : 1,
        )
      }
      if (response.command.startsWith('crust activity-runs ')) {
        expect(response.stdout).toBe('1|build|agent|evaluation|fail\n')
        expect(response.exit).toBe(0)
      }
    }
  },
)
