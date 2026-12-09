import { expect, test } from 'bun:test'
import { failedAttemptTitle, failedTaskTitle } from './derive-failed-attempts'

for (const { label, title, expected } of [
  {
    label: 'build attempt',
    title: () => failedAttemptTitle('build'),
    expected: 'build — failed, replaced by a later attempt',
  },
  {
    label: 'unnamed attempt',
    title: () => failedAttemptTitle(''),
    expected: ' — failed, replaced by a later attempt',
  },
  {
    label: 'verify-all task',
    title: () => failedTaskTitle('verify-all'),
    expected: 'verify-all — repository task failed',
  },
]) {
  test(
    [
      `given a ${label} @SC4`,
      'when formatting its hover description',
      'it should explain the failure',
    ].join(', '),
    () => {
      // given
      // when
      const actual = title()
      // then
      expect(actual).toBe(expected)
    },
  )
}
