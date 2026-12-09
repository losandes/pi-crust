import { expect, test } from 'bun:test'
import type { TActivityRunState, TRunState } from '../../../../lib/contracts'
import { carriedFrom, importedRunCarry, importRecorded } from './imported-run'

for (const mode of [
  'recorded',
  'incomplete',
  'missing',
  'fresh',
  'unnamed',
] as const) {
  test(
    [
      `given ${mode} import completion`,
      'when checking replay eligibility',
      'it should require resume a run id and completed import',
    ].join(', '),
    () => {
      // given
      const readState = () =>
        mode === 'missing'
          ? undefined
          : state(mode === 'incomplete' ? [] : ['import'])
      // when
      const actual = importRecorded({ readState })({
        runId: mode === 'unnamed' ? undefined : 'destination',
        resume: mode !== 'fresh',
      })
      // then
      expect(actual).toBe(mode === 'recorded')
    },
  )
}

const rows = ['request', 'import', 'plan', 'build'].map(
  (name, seq): TActivityRunState => ({
    name,
    seq,
    status: name === 'build' ? 'fail' : 'success',
    activity_run_id: name,
    kind: 'agent',
    owner: name,
    description: '',
    error: undefined,
    started_at: undefined,
    ended_at: undefined,
    gates: [],
    logs: [],
  }),
)
const state = (completed: readonly string[] = []): TRunState => ({
  run_id: 'fixture',
  lifecycle: 'ship',
  name: '',
  request: '',
  status: 'fail',
  stopped: undefined,
  ended: undefined,
  engineer: 'tester',
  started_at: undefined,
  ended_at: undefined,
  tokens: 0,
  cost: 0,
  activityRuns: rows,
  completed,
  resume_from: undefined,
  resumable: true,
  failed_gates: [],
  warnings: [],
  envelopes: [],
})
for (const mode of [
  'no-source',
  'completed',
  'completed-missing',
  'incomplete',
  'start',
  'absent',
  'unnamed',
] as const) {
  test(
    [
      'given imported run history',
      `when preparing ${mode}`,
      'it should read destination completion before considering the source',
    ].join(', '),
    () => {
      // given
      let calls: readonly string[] = []
      const readState = (id: string) => {
        calls = [...calls, id]
        return id === 'destination'
          ? state(mode.startsWith('completed') ? ['import'] : [])
          : mode === 'absent' || mode === 'completed-missing'
            ? undefined
            : state()
      }
      // when
      const actual = importedRunCarry({ readState })({
        imports:
          mode === 'no-source'
            ? []
            : [{ kind: 'run', written: 'deadbeef', runId: 'deadbeef' }],
        runId: mode === 'unnamed' ? undefined : 'destination',
        resume: mode !== 'start',
      })
      // then
      expect(actual.map((row) => row.name)).toEqual(
        mode === 'no-source' ||
          mode.startsWith('completed') ||
          mode === 'absent'
          ? []
          : ['plan'],
      )
      expect(calls).toEqual(
        mode === 'no-source'
          ? []
          : mode.startsWith('completed')
            ? ['destination']
            : mode === 'start' || mode === 'unnamed'
              ? ['deadbeef']
              : ['destination', 'deadbeef'],
      )
      expect(carriedFrom(rows).map((row) => row.name)).toEqual(['plan'])
    },
  )
}
