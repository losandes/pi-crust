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
  ['build', ['identify', 'plan']],
  ['plan', ['identify', 'conceptualize']],
  ['conceptualize', ['identify', 'technical-research']],
  ['design', ['identify', 'conceptualize']],
  ['design', ['identify', 'conceptualize', 'plan']],
  ['test', ['identify', 'plan', 'build']],
  ['test-tdd', ['diagnose', 'plan']],
] as const) {
  test(
    [
      `given ${activity} after ${earlier.join(', ')}`,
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
