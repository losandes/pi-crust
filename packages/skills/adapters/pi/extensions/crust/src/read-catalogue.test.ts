import { expect, test } from 'bun:test'
import {
  CATALOGUE_TIMEOUT_MS,
  CATALOGUE_TTL_MS,
  createCatalogueReader,
} from './read-catalogue.ts'
import type { TCrustListRun } from './run-crust-list.ts'

const valid: TCrustListRun = {
  outcome: 'ok',
  stdout: JSON.stringify({ schema_version: 1, lifecycles: [], activities: [] }),
}
for (const { run, expected } of [
  {
    run: valid,
    expected: { status: 'ok', data: { lifecycles: [], activities: [] } },
  },
  {
    run: { outcome: 'not-found' },
    expected: { status: 'error', error: 'crust-not-found' },
  },
  {
    run: { outcome: 'failed' },
    expected: { status: 'error', error: 'catalogue-unavailable' },
  },
  {
    run: { outcome: 'timed-out' },
    expected: { status: 'error', error: 'catalogue-unavailable' },
  },
  {
    run: { outcome: 'ok', stdout: 'bad' },
    expected: { status: 'error', error: 'catalogue-unavailable' },
  },
] satisfies readonly Readonly<{ run: TCrustListRun; expected: unknown }>[]) {
  test(
    [
      `given runner ${JSON.stringify(run)}`,
      'when reading',
      'it should map the outcome and reuse failed and successful reads',
    ].join(', '),
    async () => {
      // given
      let calls: unknown[] = []
      let clock = 0
      const read = createCatalogueReader({
        now: () => clock,
        runCrustList: (options) => {
          calls = [...calls, options]
          return Promise.resolve(run)
        },
      })
      // when
      const first = await read('/repo')
      clock = 4999
      const second = await read('/repo')
      clock = CATALOGUE_TTL_MS
      const third = await read('/repo')
      // then
      expect(first).toEqual(expected)
      expect(second).toBe(first)
      expect(third).toEqual(expected)
      expect(calls).toEqual([
        { cwd: '/repo', timeoutMs: CATALOGUE_TIMEOUT_MS },
        { cwd: '/repo', timeoutMs: 2000 },
      ])
    },
  )
}
test(
  [
    'given an unsettled read',
    'when the same cwd is requested twice',
    'it should share one promise measured from start',
  ].join(', '),
  async () => {
    // given
    let clock = 0
    let calls = 0
    const pending = Promise.withResolvers<TCrustListRun>()
    const read = createCatalogueReader({
      now: () => clock,
      runCrustList: () => {
        calls += 1
        return pending.promise
      },
    })
    // when
    const first = read('/repo')
    clock = 4999
    const second = read('/repo')
    pending.resolve(valid)
    await first
    clock = 5000
    const third = read('/repo')
    // then
    expect(first).toBe(second)
    expect(third).not.toBe(first)
    expect(calls).toBe(2)
    await third
  },
)
test(
  [
    'given independent readers and a cwd change',
    'when reading',
    'it should retain only one entry per reader',
  ].join(', '),
  async () => {
    // given
    let calls: string[] = []
    const deps = {
      now: () => 0,
      runCrustList: ({ cwd }: Readonly<{ cwd: string }>) => {
        calls = [...calls, cwd]
        return Promise.resolve(valid)
      },
    }
    const read = createCatalogueReader(deps)
    const other = createCatalogueReader(deps)
    // when
    await read('/a')
    await read('/b')
    await read('/a')
    await other('/a')
    // then
    expect(calls).toEqual(['/a', '/b', '/a', '/a'])
  },
)
