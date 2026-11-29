import { expect, test } from 'bun:test'
import { activityConfigSchema, taskSchema } from '../../../../lib/contracts'
import { existingTaskPaths, selectTaskPaths } from './select-task-paths'

for (const kind of ['before', 'after'] as const) {
  test(
    [
      `given a ${kind} trigger naming a canonical Activity alias`,
      'when selecting over its stage',
      'it should match by canonical name only at the declared moment',
    ].join(', '),
    () => {
      // given
      const activities = [
        activityConfigSchema.parse({
          name: 'build',
          aliases: ['implement'],
          prompts: '.',
        }),
      ]
      const task = taskSchema.parse({
        when: [{ [kind]: 'implement' }],
        match: ['*.ts'],
        run: 'true',
      })
      const contribution = {
        instance: 'build_2',
        activity: 'build',
        paths: ['a.ts', 'a.md'],
      }
      // when
      const actual = selectTaskPaths(activities, (paths) => paths, task, {
        kind,
        stage: ['review', 'build'],
      })(contribution)
      // then
      expect(actual).toEqual(['a.ts'])
      expect(
        selectTaskPaths(activities, (paths) => paths, task)(contribution),
      ).toEqual([])
      expect(
        selectTaskPaths(activities, (paths) => paths, task, {
          kind,
          stage: ['review'],
        })(contribution),
      ).toEqual([])
    },
  )
}

test(
  [
    'given a task with an alias in its skip list and paths including a deletion',
    'when selecting paths for multiple instances',
    'it should exclude the skipped canonical Activity, deleted files and nonmatching paths',
  ].join(', '),
  () => {
    // given
    const activities = [
      activityConfigSchema.parse({
        name: 'diagnose',
        aliases: ['debug'],
        prompts: '.',
      }),
    ]
    const task = taskSchema.parse({
      when: [{ on: 'change', skip: ['debug', 'unknown'] }],
      match: ['*.ts'],
      run: 'true',
    })
    const paths = ['a.ts', 'deleted.ts', 'nested/b.ts', 'c.md']
    const existing = existingTaskPaths(
      { exists: (path) => path !== '/root/deleted.ts' },
      '/root',
    )
    // when
    const select = selectTaskPaths(activities, existing, task)
    // then
    expect(
      select({ instance: 'diagnose_2', activity: 'diagnose', paths }),
    ).toEqual([])
    expect(select({ instance: 'build', activity: 'build', paths })).toEqual([
      'a.ts',
    ])
    expect(
      select({ instance: 'working tree', activity: undefined, paths }),
    ).toEqual(['a.ts'])
  },
)

test(
  [
    'given a change task matching TypeScript globstars',
    'when selecting root-level and nested changed paths',
    'it should include matching files at either depth and exclude other extensions',
  ].join(', '),
  () => {
    // given
    const task = taskSchema.parse({
      when: [{ on: 'change' }],
      match: ['**/*.ts', '**/*.tsx'],
      run: 'true',
    })
    const paths = ['index.ts', 'src/index.ts', 'app.tsx', 'README.md']

    // when
    const actual = selectTaskPaths(
      [],
      (paths) => paths,
      task,
    )({
      instance: 'build',
      activity: 'build',
      paths,
    })

    // then
    expect(actual).toEqual(['index.ts', 'src/index.ts', 'app.tsx'])
  },
)
