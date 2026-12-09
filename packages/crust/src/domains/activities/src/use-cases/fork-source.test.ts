import { expect, test } from 'bun:test'
import { importOutputSchema, type TUpstream } from '../../../../lib/contracts'
import { forkSource } from './fork-source'

for (const mode of [
  'matching',
  'other',
  'absent',
  'invalid',
  'document',
] as const) {
  test(
    [
      `given ${mode} upstream conversation`,
      'when locating the fork source',
      'it should address only the named agent',
    ].join(', '),
    () => {
      // given
      const invalidEnvelope = {
        ...importOutputSchema.parse({ status: 'success' }),
        sources: 'invalid',
      }
      const upstream: readonly TUpstream[] =
        mode === 'absent'
          ? []
          : [
              {
                activity: 'import',
                envelope:
                  mode === 'invalid'
                    ? invalidEnvelope
                    : importOutputSchema.parse({
                        status: 'success',
                        sources: [
                          {
                            kind:
                              mode === 'document' ? 'document' : 'pi-session',
                            address: '/source.jsonl',
                            forked_activity:
                              mode === 'other' ? 'plan' : 'identify',
                          },
                        ],
                      }),
              },
            ]
      // when
      const actual = forkSource(upstream, 'identify')
      // then
      expect(actual).toBe(mode === 'matching' ? '/source.jsonl' : undefined)
    },
  )
}
