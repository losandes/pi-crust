import { expect, spyOn, test } from 'bun:test'
import { mount } from '@/lib/testing/component-fixture.test'
import type { TTreeWarning } from '../usecases/warnings'
import { TreeWarnings } from './TreeWarnings'

const REPEATED_PATH =
  'warn read of node_modules by bash (matched in a shell command, best-effort)'

test(
  [
    'given TreeWarnings',
    'when all four kind groups repeat a path within a warning',
    'it should render both lines in every group without a duplicate-key error',
  ].join(', '),
  async () => {
    // given
    const warnings: readonly TTreeWarning[] = (
      ['unexpected', 'overstep', 'refusal', 'uncommitted'] as const
    ).map((kind) => ({
      kind,
      activities: ['build'],
      activityRunIds: ['build-attempt'],
      stage: 'build',
      paths: [REPEATED_PATH, REPEATED_PATH],
      note: '',
    }))

    const errors = spyOn(console, 'error').mockImplementation(() => {})
    try {
      // when
      await using view = await mount(<TreeWarnings warnings={warnings} />)

      // then
      const sections = [...view.container.querySelectorAll('section')]
      expect(sections).toHaveLength(4)
      for (const section of sections) {
        expect(
          [...section.querySelectorAll('li')].map((li) => li.textContent),
        ).toEqual([REPEATED_PATH, REPEATED_PATH])
      }
      expect(errors.mock.calls.flat().map(String).join(' ')).not.toContain(
        'Encountered two children with the same key',
      )
    } finally {
      errors.mockRestore()
    }
  },
)

test(
  [
    'given TreeWarnings',
    'when two warnings in one group share kind, stage, Activity Run ids and paths',
    'it should render both notes without a duplicate-key console warning',
  ].join(', '),
  async () => {
    // given
    const warnings: readonly TTreeWarning[] = [
      {
        kind: 'refusal',
        activities: ['build'],
        activityRunIds: ['build-attempt'],
        stage: 'build',
        paths: [REPEATED_PATH],
        note: 'first match',
      },
      {
        kind: 'refusal',
        activities: ['build'],
        activityRunIds: ['build-attempt'],
        stage: 'build',
        paths: [REPEATED_PATH],
        note: 'second match',
      },
    ]

    const errors = spyOn(console, 'error').mockImplementation(() => {})
    try {
      // when
      await using view = await mount(<TreeWarnings warnings={warnings} />)

      // then
      expect(view.container.textContent).toContain('first match')
      expect(view.container.textContent).toContain('second match')
      expect(errors.mock.calls.flat().map(String).join(' ')).not.toContain(
        'Encountered two children with the same key',
      )
    } finally {
      errors.mockRestore()
    }
  },
)
