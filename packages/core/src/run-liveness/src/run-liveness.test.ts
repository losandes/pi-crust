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
for (const code of ['ESRCH', 'EPERM', 'other', undefined]) {
  test(
    [
      `given a probe throwing ${code}`,
      'when a pid is probed',
      'it should declare death only for ESRCH',
    ].join(', '),
    () => {
      // given
      const probe = () => {
        throw { code }
      }
      // when
      const actual = pidAlive(probe)(42)
      // then
      expect(actual).toBe(code !== 'ESRCH')
      expect(pidAlive(() => undefined)(42)).toBe(true)
    },
  )
}
