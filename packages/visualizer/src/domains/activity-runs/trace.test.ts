import { expect, test } from 'bun:test'
import { isEngineerReject } from './trace'

for (const kind of ['engineer', 'agent'] as const)
  test(
    [
      'given a block named reject',
      `when the public trace API classifies ${kind}`,
      'it should mark only the engineer action',
    ].join(', '),
    () => {
      // given
      // when
      const actual = isEngineerReject({ kind, name: 'reject' })
      // then
      expect(actual).toBe(kind === 'engineer')
    },
  )
