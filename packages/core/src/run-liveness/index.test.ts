import { expect, test } from 'bun:test'
import { DIED_REASON, pidAlive, presentedStatus, runLiveness } from './index'

test(
  [
    'given an absent run process',
    'when read through the public API',
    'it should present failure',
  ].join(', '),
  () => {
    // given
    const alive = pidAlive(() => {
      throw { code: 'ESRCH' }
    })
    // when
    const status = presentedStatus(
      'running',
      runLiveness(alive)([{ pid: 42, open: true }]),
    )
    // then
    expect(status).toBe('fail')
    expect(DIED_REASON).toContain('never closed its record')
  },
)
