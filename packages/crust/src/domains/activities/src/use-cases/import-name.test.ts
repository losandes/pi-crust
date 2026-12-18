import { expect, test } from 'bun:test'
import {
  activityConfigSchema,
  IMPORT_NAME,
  importOutputSchema,
  isImportName,
  LIFECYCLE_NAMES_IMPORT,
  lifecycleConfigSchema,
  lifecycleFaults,
} from '../../../../lib/contracts'
import { parseActivities } from '../../../planning'

const activity = activityConfigSchema.parse({
  name: 'build',
  output: 'buildOutput',
  prompts: '.',
})
for (const value of ['import,build', 'build,import', 'import+build']) {
  test(
    [
      'given a chain naming the engine import',
      `when parsing ${value}`,
      'it should point to --import instead',
    ].join(', '),
    () => {
      // given
      const lifecycle = lifecycleConfigSchema.parse({
        name: 'test',
        stages: [{ name: 'work', activities: ['import', 'build'] }],
      })
      // when
      const faults = lifecycleFaults(lifecycle)
      // then
      expect(faults[0]?.message).toBe(LIFECYCLE_NAMES_IMPORT('work'))
      expect(() => parseActivities(value, [activity])).toThrow(
        '--import <source>',
      )
      expect(isImportName(IMPORT_NAME)).toBe(true)
      expect(isImportName('build')).toBe(false)
    },
  )
}

test(
  [
    'given a code import envelope',
    'when parsing its defaults',
    'it should not require context fields meant for agents',
  ].join(', '),
  () => {
    // given
    // when
    const actual = importOutputSchema.parse({
      status: 'success',
      sources: [{ kind: 'run' }],
    })
    // then
    expect(actual.sources).toEqual([
      {
        kind: 'run',
        written: '',
        address: '',
        read_at: '',
        updated_at: '',
        sha256: '',
        head: '',
        differs_from_head: false,
        session_id: '',
        forked_session_id: '',
        forked_activity: '',
        number: 0,
        run_id: '',
      },
    ])
    expect(actual.documents).toEqual([])
    expect(actual.comments).toEqual([])
    expect(actual.unattributed_status).toBe('none')
  },
)
