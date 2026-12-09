import { expect, test } from 'bun:test'
import { addCheck, emptyReport, reportPassed, violationsOf } from './gate'

for (const { ok, note, expected } of [
  { ok: true, note: '', expected: [] },
  { ok: false, note: 'missing', expected: ['file: missing'] },
  { ok: false, note: '', expected: ['file: failed'] },
])
  test(
    [
      'given a gate report',
      `when appending ${ok} with note "${note}"`,
      'it should preserve the input and derive its verdict',
    ].join(', '),
    () => {
      // given
      const original = { checks: [...emptyReport.checks] }
      // when
      const result = addCheck(original, 'file', ok, note)
      // then
      expect(original.checks).toEqual([])
      expect(result.checks).toEqual([{ item: 'file', ok, note }])
      expect(violationsOf(result)).toEqual(expected)
      expect(reportPassed(result)).toBe(ok)
      expect(reportPassed(emptyReport)).toBe(true)
    },
  )

test(
  [
    'given a gate report',
    'when appending without a note',
    'it should use the default failure message',
  ].join(', '),
  () => {
    // given
    // when
    const actual = addCheck(emptyReport, 'file', false)
    // then
    expect(violationsOf(actual)).toEqual(['file: failed'])
  },
)
