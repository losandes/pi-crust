import { expect, test } from 'bun:test'
import { SESSION_STATUSES } from '@shared/types'
import {
  ARCHIVED_OPTIONS,
  DEFAULT_FILTERS,
  FILTER_KEYS,
  FILTER_LABELS,
  STATUS_ORDER,
} from './filters'

test(
  [
    'given session filter options',
    'when statuses are ordered',
    'it should include each status with stopped immediately after waiting',
  ].join(', '),
  () => {
    // given
    // when
    const statuses = STATUS_ORDER
    // then
    expect([...statuses].toSorted()).toEqual([...SESSION_STATUSES].toSorted())
    expect(statuses[statuses.indexOf('waiting') + 1]).toBe('stopped')
    expect(Object.keys(FILTER_LABELS)).toEqual([...FILTER_KEYS])
    expect(DEFAULT_FILTERS.archived).toEqual([ARCHIVED_OPTIONS[0]])
  },
)
