import { expect, test } from 'bun:test'
import { DECISIONS, decisionsFor } from './steering'

for (const kind of ['escalated', 'plan', 'acceptance', 'delivery', '', 'other'])
  test(
    [
      'given a wait',
      `when decisions for ${kind} are requested`,
      'it should offer only applicable choices',
    ].join(', '),
    () => {
      // given — the table supplies the wait kind
      // when
      const actual = decisionsFor(kind)
      // then
      expect(actual).toEqual(
        ['escalated', 'plan', 'acceptance'].includes(kind)
          ? DECISIONS
          : ['end'],
      )
    },
  )
