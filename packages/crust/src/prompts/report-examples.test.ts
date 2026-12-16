import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { envelopeNamed } from '../lib/contracts'
import { shippedConfig } from '../testing/shipped-layer'

for (const [activity, file] of [
  ['plan', 'user.md'],
  ['plan', 'revise.md'],
  ['plan-comprehension', 'user.md'],
  ['plan-readiness', 'user.md'],
  ['build', 'revise.md'],
  ['test', 'revise.md'],
  ['triage-feedback', 'user.md'],
] as const) {
  test(
    [
      `given the shipped ${activity}/${file} Report example`,
      'when parsing it against the configured output envelope',
      'it should satisfy that envelope schema',
    ].join(', '),
    () => {
      // given
      const configured = shippedConfig().activities.find(
        (entry) => entry.name === activity,
      )
      if (configured === undefined) throw new Error(`missing ${activity}`)
      const envelope = envelopeNamed(configured.output)
      if (envelope === undefined)
        throw new Error(`missing envelope ${configured.output}`)
      const prompt = readFileSync(join(configured.prompts, file), 'utf8')
      const report = prompt.split('## Report')[1] ?? ''
      const example = report.match(/```json\n([\s\S]*?)\n```/)?.[1] ?? ''

      // when
      const actual = envelope.schema.safeParse(JSON.parse(example))

      // then
      expect(actual.success).toBe(true)
    },
  )
}
