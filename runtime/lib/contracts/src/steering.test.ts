import { expect, test } from 'bun:test'
import {
  DECISIONS,
  decisionLabelsFor,
  decisionsFor,
  rejectAvailable,
} from './steering'

for (const kind of ['escalated', 'plan', 'acceptance', 'delivery', ''])
  for (const revises of [
    undefined,
    { activity: 'build', run: 'revise', reviews: ['review'] },
  ])
    test(
      [
        'given a wait',
        `when listing ${kind} with target ${Boolean(revises)}`,
        'it should offer reject only where work can revise',
      ].join(', '),
      () => {
        // given
        const available =
          kind === 'escalated' ||
          kind === 'plan' ||
          (kind === 'acceptance' && revises !== undefined)
        // when
        const actual = decisionLabelsFor({ kind, revises })
        // then
        expect(rejectAvailable({ kind, revises })).toBe(available)
        expect(actual).toEqual(
          available
            ? ['approve', 'answer', 'reject', 'end']
            : decisionsFor(kind),
        )
      },
    )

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
