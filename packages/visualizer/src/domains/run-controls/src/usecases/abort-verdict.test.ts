import { expect, test } from 'bun:test'
import type { TWriteResult } from '@/lib/api-client'
import { abortOutcome } from './abort-verdict'

for (const mode of [
  'refused',
  'stopped',
  'not_effective',
  'malformed',
] as const) {
  test(
    [
      `given an abort response ${mode}`,
      'when interpreted for the operator',
      'it should never assume an unverified stop',
    ].join(', '),
    () => {
      // given
      const input: TWriteResult =
        mode === 'refused'
          ? { ok: false, problem: 'unauthorized' }
          : {
              ok: true,
              data:
                mode === 'malformed'
                  ? {}
                  : { outcome: mode, reason: 'already ended' },
            }
      // when
      const result = abortOutcome(input)
      // then
      if (mode === 'refused' || mode === 'stopped') expect(result).toBe(input)
      else
        expect(result).toEqual({
          ok: false,
          problem: `the abort did not take effect: ${mode === 'malformed' ? 'the server did not say what happened' : 'already ended'}`,
        })
    },
  )
}
