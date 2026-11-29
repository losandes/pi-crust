import { expect, test } from 'bun:test'
import { userMessage } from '../domains/activities/src/use-cases/execute-agent'
import { render, revisePromptPath } from '../domains/agents'
import { shippedConfig } from '../testing/shipped-layer'

const compose = userMessage({ render, reviseReference: revisePromptPath })
const message = (activity: string, earlier: readonly string[]) => {
  const prompts = shippedConfig().activities.find(
    (entry) => entry.name === activity,
  )?.prompts
  if (prompts === undefined) throw new Error(`missing ${activity}`)
  const entries = earlier.map(
    (name) =>
      `## from ${name}\n\n${JSON.stringify({ sentinel: `REPORT_${name}` })}`,
  )
  return {
    prompts,
    variables: {
      prompt: 'implement the request',
      previous_envelope: entries.at(-1) ?? '(none)',
      previous_envelopes: entries.join('\n\n') || '(none)',
      context_handoff_dir: '/run/context_handoff',
      output_document: '/run/context_handoff/output.md',
      trust_stance: 'provisional',
    },
    steering: '',
    feedback: [],
    blockingFindings: [],
  }
}

for (const [activity, earlier] of [
  ['conceptualize', ['identify', 'technical-research']],
  ['design', ['identify', 'conceptualize']],
  ['design', ['identify', 'conceptualize', 'plan']],
  ['test', ['identify', 'plan', 'build']],
  ['test-tdd', ['diagnose', 'plan']],
] as const) {
  test(
    [
      `given @SC7 ${activity} after ${earlier.join(', ')}`,
      'when composing its instructions through its configured prompt directory',
      'it should include every attributed earlier report with all variables rendered',
    ].join(', '),
    () => {
      // given
      const input = message(activity, earlier)
      // when
      const actual = compose(input)
      // then
      for (const name of earlier) {
        expect(actual).toContain(`## from ${name}`)
        expect(actual).toContain(`REPORT_${name}`)
      }
      expect(actual).not.toContain('{{')
    },
  )
}

const NONE_RULE =
  '- When `previous_envelopes` is `(none)`, no Activity ran before you: work from `prompt`. An Activity named above that did not run is not a reason to report `status: "fail"`.'
const INSTRUCTIONS = {
  conceptualize: [
    '- When there is a `## from identify` entry: satisfy every entry of its `success_criteria`, respect every entry of its `constraints`, and leave what its `out_of_scope` lists outside your architecture. `/run/context_handoff/identify.md` states the same criteria numbered `SC<n>`; read it.',
    '- When there is a `## from scout` entry, or an entry whose Activity name ends in `-research`: use its `findings` as what is already established, and name in `facts` each one your architecture depends on.',
    NONE_RULE,
  ],
  design: [
    '- When there is a `## from conceptualize` entry: take the logical architecture from its `logical_architecture`, hold every entry of its `invariants`, and answer every entry of its `observability_questions`. This applies when another Activity, such as `plan`, ran after `conceptualize`.',
    '- When there is a `## from identify` entry: take the success criteria from its `success_criteria` and the constraints from its `constraints`. `/run/context_handoff/identify.md` states the same criteria numbered `SC<n>`; read it.',
    NONE_RULE,
  ],
  test: [
    '- When there is a `## from plan` entry: write your tests from that plan. Read in full the plan document its `artifacts` lists. This applies when `build` ran after `plan`.',
    '- When there is a `## from diagnose` entry: its `reproducing_test` is the test the next section governs. This applies when `plan` ran after `diagnose`.',
    NONE_RULE,
  ],
} as const

for (const activity of [
  'conceptualize',
  'design',
  'test',
  'test-tdd',
] as const) {
  test(
    [
      `given @SC8 @SC9 @SC10 ${activity} with earlier work`,
      'when composing its instructions',
      'it should direct the Activity to the reports its job depends on',
    ].join(', '),
    () => {
      // given
      const input = message(activity, ['identify', 'plan'])
      const instructions =
        INSTRUCTIONS[activity === 'test-tdd' ? 'test' : activity]
      // when
      const actual = compose(input)
      // then
      for (const line of instructions) expect(actual).toContain(line)
    },
  )

  test(
    [
      `given @SC13 ${activity} as the first Activity`,
      'when composing its instructions without earlier work',
      'it should state both absences and allow work from the prompt',
    ].join(', '),
    () => {
      // given
      const input = message(activity, [])
      // when
      const actual = compose(input)
      // then
      expect(actual).toContain('### previous_envelope\n\n(none)')
      expect(actual).toContain('### previous_envelopes\n\n(none)')
      expect(actual).toContain(NONE_RULE)
    },
  )
}
