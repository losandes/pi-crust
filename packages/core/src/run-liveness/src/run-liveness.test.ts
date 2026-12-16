import { expect, test } from 'bun:test'
import { pidAlive, presentedStatus, runLiveness } from './run-liveness'

for (const [name, rows, result] of [
  ['missing', [], 'unknown'],
  ['open live', [{ pid: 1, open: true }], 'alive'],
  ['closed live', [{ pid: 1, open: false }], 'dead'],
  ['open absent', [{ pid: 2, open: true }], 'dead'],
] as const) {
  test(
    [
      `given ${name} process rows`,
      'when liveness is read',
      'it should distinguish live, dead and unknown',
    ].join(', '),
    () => {
      // given
      // when
      const actual = runLiveness((pid) => pid === 1)(rows)
      // then
      expect(actual).toBe(result)
      expect(presentedStatus('running', actual)).toBe(
        result === 'dead' ? 'fail' : 'running',
      )
      expect(presentedStatus('stopped', actual)).toBe('stopped')
    },
  )
}
for (const [name, probe, alive] of [
  [
    'throwing an error with code ESRCH',
    () => {
      throw { code: 'ESRCH' }
    },
    false,
  ],
  [
    'throwing an error with code EPERM',
    () => {
      throw { code: 'EPERM' }
    },
    true,
  ],
  [
    'throwing an error with another code',
    () => {
      throw { code: 'other' }
    },
    true,
  ],
  [
    'throwing an error with no code',
    () => {
      throw { code: undefined }
    },
    true,
  ],
  ['returning without throwing', () => undefined, true],
] as const) {
  test(
    [
      `given a probe ${name}`,
      'when checking whether a process is alive',
      `it should report the process as ${alive ? 'alive' : 'dead'}`,
    ].join(', '),
    () => {
      // given
      const pid = 42
      // when
      const actual = pidAlive(probe)(pid)
      // then
      expect(actual).toBe(alive)
    },
  )
}
