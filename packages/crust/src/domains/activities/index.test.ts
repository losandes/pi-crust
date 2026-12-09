import { expect, test } from 'bun:test'
import { unknownActivityNames } from './index'

test(
  [
    'given @SC10 public Activity name validation',
    'when an unknown and import are named',
    'it should keep only the unknown name',
  ].join(', '),
  () => {
    // given
    const names = ['no-such-activity', 'import']
    // when
    const actual = unknownActivityNames([], names)
    // then
    expect(actual).toEqual(['no-such-activity'])
  },
)
