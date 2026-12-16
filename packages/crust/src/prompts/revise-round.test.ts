import { expect, test } from 'bun:test'
import { join } from 'node:path'
import type { TUserMessage } from '../domains/activities/src/use-cases/execute-agent'
import {
  findingsBlock,
  userMessage,
} from '../domains/activities/src/use-cases/execute-agent'
import { render, revisePromptPath } from '../domains/agents'

const VARIABLES = {
  prompt: 'SENTINEL_ORIGINAL_TASK',
  previous_envelope: 'SENTINEL_PREVIOUS_ENVELOPE',
  previous_envelopes: 'SENTINEL_PREVIOUS_ENVELOPES',
  context_handoff_dir: 'SENTINEL_HANDOFF',
  output_document: 'SENTINEL_OUTPUT',
  changed_files: 'SENTINEL_CHANGED_FILES',
  change_base: 'SENTINEL_CHANGE_BASE',
  step_catalogue: 'SENTINEL_CATALOGUE',
  trust_stance: 'SENTINEL_TRUST',
}
const FINDINGS = ['SENTINEL_FINDING_ONE', 'SENTINEL_FINDING_TWO']
const messageFor = (activity: 'build' | 'test' | 'plan'): TUserMessage => ({
  prompts: join(import.meta.dir, activity),
  variables: VARIABLES,
  steering: 'SENTINEL_STEERING',
  feedback: [],
  blockingFindings: FINDINGS,
})
const compose = userMessage({ render, reviseReference: revisePromptPath })

for (const activity of ['build', 'test', 'plan'] as const) {
  test(
    [
      `given the shipped ${activity} prompts and two review findings`,
      'when composing a revise round',
      'it should send the findings-only task with steering and review attribution',
    ].join(', '),
    () => {
      // given
      const message = messageFor(activity)

      // when
      const actual = compose(message)

      // then
      expect(actual).not.toContain(VARIABLES.prompt)
      expect(actual).not.toContain('{{')
      expect(actual).toContain('## Blocking findings from review')
      for (const finding of FINDINGS) expect(actual).toContain(`- ${finding}`)
      expect(actual).not.toContain('## What failed last time')
      expect(actual).not.toContain("rejected by this repository's gates")
      expect(actual).not.toContain('They are checked again')
      expect(actual).toContain(
        "Give every finding exactly one answer: fix it, or dispute it in `disputes` with evidence a third party can re-check. A finding that one of this repository's declared checks decides may not be disputed. Fix it.",
      )
      expect(actual).toContain(message.steering)
      expect(actual).toContain(VARIABLES.previous_envelope)
      expect(actual).toContain(VARIABLES.previous_envelopes)
      expect(actual.endsWith(findingsBlock(FINDINGS))).toBe(true)
    },
  )
}

for (const feedback of [[], ['suite: exit 1']]) {
  test(
    [
      `given build with no findings and ${feedback.length} gate violations`,
      'when composing its user message',
      'it should preserve the full task and append only gate feedback when present',
    ].join(', '),
    () => {
      // given
      const message = { ...messageFor('build'), feedback, blockingFindings: [] }

      // when
      const actual = compose(message)

      // then
      expect(actual).toContain(VARIABLES.prompt)
      expect(actual).toContain(message.steering)
      expect(actual).not.toContain('## Blocking findings from review')
      if (feedback.length === 0)
        expect(actual).not.toContain('## What failed last time')
      else {
        expect(actual).toContain('## What failed last time')
        expect(actual).toContain("rejected by this repository's gates")
        expect(actual).toContain(
          'They are checked again, the same way, when you are done.',
        )
        expect(actual).toContain('- suite: exit 1')
      }
    },
  )
}

test(
  [
    'given a revise attempt rejected by a gate',
    'when both feedback and review findings are present',
    'it should send exactly the ordinary gate-retry message',
  ].join(', '),
  () => {
    // given
    const message = { ...messageFor('build'), feedback: ['suite: exit 1'] }

    // when
    const actual = compose(message)

    // then
    expect(actual).toBe(compose({ ...message, blockingFindings: [] }))
  },
)
