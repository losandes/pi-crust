import { expect, test } from 'bun:test'
import {
  activityRunParams,
  crustConfigSchema,
  type TActivity,
  type TUnit,
} from '../../../../lib/contracts'
import { forkTarget } from './fork-target'

const activity = (
  name: string,
  kind: 'agent' | 'code' = 'agent',
): TActivity => ({
  name,
  instance: name,
  params: activityRunParams({
    name,
    kind,
    owner: name,
    description: 'Perform the fixture work',
  }),
  requires: [],
  gates: [],
  attempts: 1,
  commit: false,
  execute: () => Promise.reject(new Error('not executed')),
  replay: () => Promise.reject(new Error('not replayed')),
})
for (const mode of [
  'serial',
  'carried-first',
  'carried-all',
  'empty',
  'concurrent',
  'code',
  'claude',
] as const) {
  test(
    [
      `given ${mode} initial execution`,
      'when choosing the conversation target',
      'it should select one pi agent or explain the refusal',
    ].join(', '),
    () => {
      // given
      const cfg = crustConfigSchema.parse({
        agents: [
          {
            name: 'a',
            prompts: '.',
            writes: [],
            coding_agent: mode === 'claude' ? 'claude_code' : 'pi',
          },
          { name: 'b', prompts: '.', writes: [] },
        ],
      })
      const units: readonly TUnit[] =
        mode === 'empty'
          ? []
          : [
              {
                stage: 'first',
                strategy: mode === 'concurrent' ? 'concurrent' : 'serial',
                activities:
                  mode === 'concurrent'
                    ? [activity('a'), activity('b')]
                    : [activity('a', mode === 'code' ? 'code' : 'agent')],
                endsStage: true,
              },
              {
                stage: 'second',
                strategy: 'serial',
                activities: [activity('b')],
                endsStage: true,
              },
            ]
      // when
      const actual = forkTarget({
        cfg,
        units,
        carried:
          mode === 'carried-all'
            ? ['a', 'b']
            : mode === 'carried-first'
              ? ['a']
              : [],
      })
      // then
      if (mode === 'serial' || mode === 'carried-first')
        expect(actual).toEqual({
          status: 'ok',
          data: mode === 'serial' ? 'a' : 'b',
        })
      else {
        expect(actual.status).toBe('error')
        if (actual.status === 'error')
          expect(actual.error.message).toContain(
            mode === 'concurrent'
              ? "Stage 'first' runs a, b concurrently"
              : mode === 'code'
                ? "Activity 'a' is a code Activity"
                : mode === 'claude'
                  ? "Activity 'a' runs on claude_code"
                  : 'no Activity of this run executes before delivery',
          )
      }
    },
  )
}
