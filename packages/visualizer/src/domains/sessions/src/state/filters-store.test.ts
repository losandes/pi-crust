import { expect, test } from 'bun:test'
import { DEFAULT_FILTERS } from '../typedefs/filters'
import { readFilters, saveFilters } from './filters-store'

for (const { name, storage } of [
  { name: 'nothing stored', storage: { getItem: () => null } },
  { name: 'malformed JSON', storage: { getItem: () => 'not json' } },
  { name: 'a non-object payload', storage: { getItem: () => '42' } },
  {
    name: 'storage that throws',
    storage: {
      getItem: () => {
        throw new Error('blocked')
      },
    },
  },
]) {
  test(
    [
      `given ${name}`,
      'when reading filters',
      'it should fall back to the defaults for every category',
    ].join(', '),
    () => {
      // given
      // when
      const actual = readFilters(storage)

      // then
      expect(actual).toEqual(DEFAULT_FILTERS)
    },
  )
}

test(
  [
    'given a stored payload missing some categories',
    'when reading filters',
    'it should keep stored categories and default only the missing ones',
  ].join(', '),
  () => {
    // given
    const storage = {
      getItem: () => JSON.stringify({ workspace: ['alpha'] }),
    }

    // when
    const actual = readFilters(storage)

    // then
    expect(actual).toEqual({ ...DEFAULT_FILTERS, workspace: ['alpha'] })
  },
)

test(
  [
    'given stored category arrays containing non-strings',
    'when reading filters',
    'it should keep only string entries even when none remain',
  ].join(', '),
  () => {
    // given
    const storage = {
      getItem: () =>
        JSON.stringify({ workspace: ['alpha', 1, null], branch: [2, 3] }),
    }

    // when
    const actual = readFilters(storage)

    // then
    expect(actual.workspace).toEqual(['alpha'])
    expect(actual.branch).toEqual([])
  },
)

test(
  [
    'given storage that throws',
    'when saving filters',
    'it should not propagate the storage error',
  ].join(', '),
  () => {
    // given
    const storage = {
      setItem: () => {
        throw new Error('blocked')
      },
    }

    // when
    const act = () => saveFilters(storage, DEFAULT_FILTERS)

    // then
    expect(act).not.toThrow()
  },
)

test(
  [
    'given filters with selections in every category',
    'when saving and reading them from the same storage',
    'it should restore the filters unchanged',
  ].join(', '),
  () => {
    // given
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value)
      },
    }
    const filters = {
      repository: ['/repo'],
      workspace: ['alpha'],
      lifecycle: ['build'],
      status: ['fail'],
      branch: ['work'],
      archived: ['archived'],
    }

    // when
    saveFilters(storage, filters)
    const actual = readFilters(storage)

    // then
    expect(actual).toEqual(filters)
  },
)
