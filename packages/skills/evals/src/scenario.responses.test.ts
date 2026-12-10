import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { loadScenarios } from './scenario'

test(
  [
    'given the kept report responses',
    'when reading their JSON payloads',
    'it should describe the canned run and its failed build using valid JSON',
  ].join(', '),
  () => {
    // given
    const loaded = loadScenarios(join(import.meta.dirname, '../scenarios'))
    if (loaded.status !== 'ok') throw loaded.error
    // when
    const responses = loaded.data
      .flatMap((s) => s.given.responses)
      .filter((r) => r.command === 'crust report-json 5e7c0a12')
    // then
    expect(responses).toHaveLength(3)
    for (const response of responses) {
      const state = JSON.parse(response.stdout)
      expect(state.run_id).toBe('5e7c0a12')
      expect(state.resumable).toBe(true)
      expect(state.resume_from).toBe('build')
      expect(state.activityRuns[0].status).toBe('fail')
      expect(state.status).toBe(response.exit === 5 ? 'stopped' : 'fail')
    }
  },
)
