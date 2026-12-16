import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  FEEDBACK_DISPOSITIONS,
  FEEDBACK_REMEDIES,
} from '../../lib/contracts/src/envelope'

const user = readFileSync(join(import.meta.dir, 'user.md'), 'utf8')

for (const value of [...FEEDBACK_DISPOSITIONS, ...FEEDBACK_REMEDIES]) {
  test(
    [
      'given the triage procedure',
      `when teaching ${value}`,
      'it should name the contract value in backticks',
    ].join(', '),
    () => {
      // given
      // when
      const actual = user.includes(`\`${value}\``)
      // then
      expect(actual).toBe(true)
    },
  )
}
