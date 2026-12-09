import { expect, test } from 'bun:test'
import { DIED_REASON } from '@polyn/pi-crust-core/run-liveness'
import { presentRun } from './liveness'

for (const mode of [
  'dead',
  'alive',
  'unknown',
  'ended',
  'fallback',
  'error',
] as const) {
  test(
    [
      `given ${mode} presentation facts`,
      'when a wire run is presented',
      'it should derive failure only for an unclosed dead run',
    ].join(', '),
    () => {
      // given
      const run: Parameters<ReturnType<typeof presentRun>>[0] = {
        session: {
          status:
            mode === 'ended' ? ('success' as const) : ('running' as const),
          started_at: 'start',
          ended_at: null,
        },
        activityRuns: [
          {
            status: 'running' as const,
            error: mode === 'error' ? 'existing' : null,
            ended_at: null,
          },
          { status: 'success' as const, error: null, ended_at: 'done' },
        ],
      }
      const dead = !['alive', 'unknown', 'ended'].includes(mode)
      // when
      const result = presentRun({
        liveness:
          mode === 'alive' ? 'alive' : mode === 'unknown' ? 'unknown' : 'dead',
        lastEventAt: mode === 'fallback' ? undefined : 'last',
      })(run)
      // then
      if (dead) {
        expect(result.session.status).toBe('fail')
        expect(result.session.ended_at).toBe(
          mode === 'fallback' ? 'start' : 'last',
        )
        expect(result.activityRuns[0]?.error).toBe(
          mode === 'error' ? 'existing' : DIED_REASON,
        )
        expect(result.activityRuns[1]).toBe(run.activityRuns[1])
      } else expect(result).toBe(run)
    },
  )
}
