import { expect, test } from 'bun:test'
import type { spawnSync } from 'node:child_process'
import { parseProcessTable, resolveOsProcesses } from './resolve-os-processes'

test(
  [
    'given process table text',
    'when parsed',
    'it should retain valid rows and zombie states',
  ].join(', '),
  () => {
    // given
    // when
    const rows = parseProcessTable(' 1 0 1 Ss\n2 1 1 Z+\ninvalid\n\n3 a 3 S')
    // then
    expect(rows).toEqual([
      { pid: 1, ppid: 0, pgid: 1, zombie: false },
      { pid: 2, ppid: 1, pgid: 1, zombie: true },
    ])
  },
)
for (const mode of ['ok', 'failure', 'throw'] as const) {
  test(
    [
      `given a ${mode} process listing`,
      'when resolved',
      'it should omit ps itself or return no rows on failure',
    ].join(', '),
    () => {
      // given
      const spawn = (() => {
        if (mode === 'throw') throw new Error('unavailable')
        return {
          status: mode === 'ok' ? 0 : 1,
          pid: 2,
          stdout: '1 0 1 S\n2 1 1 R',
        }
      }) as unknown as typeof spawnSync
      // when
      const rows = resolveOsProcesses(spawn)()
      // then
      expect(rows).toEqual(
        mode === 'ok' ? [{ pid: 1, ppid: 0, pgid: 1, zombie: false }] : [],
      )
    },
  )
}
