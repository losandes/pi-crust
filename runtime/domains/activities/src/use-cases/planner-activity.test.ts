import { expect, test } from 'bun:test'
import {
  DEFAULT_ACTIVITY_OPTIONS,
  DEFAULT_ATTEMPTS,
  type TPlannerConfig,
} from '../../../../lib/contracts'
import { liveAgent } from './execute-agent'
import { plannerActivity } from './planner-activity'

const planner: TPlannerConfig = {
  name: 'operator',
  coding_agent: 'pi',
  model: 'fixture/operator',
  thinking: 'off',
  color: '',
  purpose: 'Choose the chain that answers the request',
  prompts: '.',
  hidden: false,
  writes: [],
}

for (const instance of [1, 2])
  for (const committing of [false, true])
    for (const injected of [false, true])
      test(
        [
          'given an operator planner',
          `when constructing instance ${instance}, committing ${committing}, injected ports ${injected}`,
          'it should keep the planner identity, engine gates and fixed attempt and commit policy',
        ].join(', '),
        () => {
          // given
          const options = { ...DEFAULT_ACTIVITY_OPTIONS, instance, committing }
          const ports = { ...liveAgent, render: () => 'canned prompt' }
          // when
          const activity = injected
            ? plannerActivity(planner, options, ports)
            : plannerActivity(planner, options)
          // then
          const name = instance === 1 ? 'operator' : 'operator_2'
          expect(activity.name).toBe('operator')
          expect(activity.instance).toBe(name)
          expect(activity.params).toMatchObject({
            name,
            kind: 'agent',
            owner: 'operator',
          })
          expect(activity.requires).toEqual(['operator'])
          expect(activity.gates.map((gate) => gate.name)).toEqual([
            'artifacts_exist',
            'files_non_empty',
            'json_parses',
            'steps_valid',
          ])
          expect(activity.attempts).toBe(DEFAULT_ATTEMPTS)
          expect(activity.commit).toBe(false)
        },
      )
