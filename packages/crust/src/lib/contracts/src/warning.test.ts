import { expect, test } from 'bun:test'
import type { TTreeWarning } from './warning'
import {
  outstandingUncommitted,
  renderWarnings,
  standingWarnings,
  warningExplanation,
  warningFromPayload,
  warningPayload,
} from './warning'

const unexpected: TTreeWarning = {
  kind: 'unexpected',
  activities: ['build'],
  activityRunIds: ['run_01_build'],
  stage: 'implement',
  paths: ['src/add.ts'],
  note: '',
}

const uncommitted: TTreeWarning = {
  kind: 'uncommitted',
  activities: ['build'],
  activityRunIds: ['run_01_build'],
  stage: 'build',
  paths: ['src/add.ts'],
  note: 'commit failed: 1Password: failed to fill whole buffer',
}

const recovered: TTreeWarning = {
  ...uncommitted,
  kind: 'recovered',
  paths: [],
  note: 'committed abc123',
}
const later: TTreeWarning = { ...uncommitted, note: 'a later refusal' }

test(
  [
    'given all seven warning kinds',
    'when explaining them',
    'it should give each kind a distinct non-empty explanation',
  ].join(', '),
  () => {
    // given
    const kinds = [
      'unexpected',
      'overstep',
      'refusal',
      'uncommitted',
      'recovered',
      'outside_workspace',
      'unverified',
    ] as const

    // when
    const actual = kinds.map(warningExplanation)

    // then
    expect(actual.every((explanation) => explanation.trim().length > 0)).toBe(
      true,
    )
    expect(new Set(actual).size).toBe(kinds.length)
  },
)

test(
  [
    'given two outside-workspace warnings and an attribution warning',
    'when rendering warnings',
    'it should group outside-workspace claims separately with their total and every path',
  ].join(', '),
  () => {
    // given
    const warnings: readonly TTreeWarning[] = [
      unexpected,
      { ...unexpected, kind: 'outside_workspace', paths: ['../one.ts'] },
      {
        ...unexpected,
        kind: 'outside_workspace',
        paths: ['../two.ts', '../three.ts'],
      },
    ]

    // when
    const actual = renderWarnings(warnings)
    const headline = actual.findIndex((line) =>
      line.includes('outside the workspace'),
    )
    const group = actual.slice(headline)

    // then
    expect(headline).toBeGreaterThan(-1)
    expect(actual[headline]).toMatch(/^3\b/)
    expect(actual[0]).toMatch(/\b1\b/)
    expect(group).toContain('    - ../one.ts')
    expect(group).toContain('    - ../two.ts')
    expect(group).toContain('    - ../three.ts')
    expect(group).not.toContain('    - src/add.ts')
  },
)

test(
  [
    'given a payload with an unknown warning kind',
    'when reading a traced warning',
    'it should return undefined',
  ].join(', '),
  () => {
    // given
    const payload = { kind: 'unknown' }

    // when
    const actual = warningFromPayload(payload)

    // then
    expect(actual).toBeUndefined()
  },
)

for (const { name, fields, expected } of [
  {
    name: 'missing fields',
    fields: {},
    expected: {
      activities: [],
      activityRunIds: [],
      stage: '',
      paths: [],
      note: '',
    },
  },
  {
    name: 'mistyped fields',
    fields: {
      activities: 'build',
      activity_run_ids: 7,
      stage: false,
      paths: {},
      note: 42,
    },
    expected: {
      activities: [],
      activityRunIds: [],
      stage: '',
      paths: [],
      note: '',
    },
  },
  {
    name: 'lists containing strings and non-strings',
    fields: {
      activities: ['build', 1],
      activity_run_ids: [false, 'build-run'],
      paths: ['src/a.ts', undefined],
    },
    expected: {
      activities: ['build'],
      activityRunIds: ['build-run'],
      stage: '',
      paths: ['src/a.ts'],
      note: '',
    },
  },
]) {
  test(
    [
      `given a warning payload with ${name}`,
      'when reading a traced warning',
      'it should default invalid fields and retain only strings in lists',
    ].join(', '),
    () => {
      // given
      const payload = { kind: 'unexpected', ...fields }

      // when
      const actual = warningFromPayload(payload)

      // then
      expect(actual).toEqual({ kind: 'unexpected', ...expected })
    },
  )
}

test(
  [
    'given overlapping unmatched paths in standing warnings',
    'when rendering the run summary',
    'it should report the distinct count and explain how to match them',
  ].join(', '),
  () => {
    // given
    const warnings: readonly TTreeWarning[] = [
      { ...unexpected, kind: 'unverified' },
      { ...unexpected, kind: 'unverified', paths: ['src/add.ts', 'README.md'] },
    ]
    // when
    const actual = renderWarnings(warnings).join('\n')
    // then
    expect(actual).toContain('2 path(s) changed that no task matched')
    expect(actual).toContain(
      'No task ran over these paths. Add a task whose `match` selects them to have the change verified.',
    )
  },
)

for (const given of [
  {
    name: 'a recovery answers a refusal',
    warnings: [uncommitted, recovered],
    expected: [],
  },
  {
    name: 'a later refusal replaces the earlier one',
    warnings: [uncommitted, later],
    expected: [later],
  },
  {
    name: 'a refusal after recovery still stands',
    warnings: [uncommitted, recovered, later],
    expected: [later],
  },
  {
    name: 'another kind is never answered',
    warnings: [unexpected, uncommitted, recovered],
    expected: [unexpected],
  },
  {
    name: 'recovery for another Activity leaves the refusal alone',
    warnings: [uncommitted, { ...recovered, activities: ['test'] }],
    expected: [uncommitted],
  },
  {
    name: 'overlap answers the whole warning',
    warnings: [{ ...uncommitted, activities: ['build', 'test'] }, recovered],
    expected: [],
  },
]) {
  test(
    [
      `given ${given.name}`,
      'when warnings are reported and outstanding commits selected',
      'it should retain only standing warnings in their original order',
    ].join(', '),
    () => {
      // given
      const warnings = structuredClone(given.warnings)

      // when
      const actual = standingWarnings(warnings)
      const outstanding = outstandingUncommitted(warnings)

      // then
      expect(actual).toEqual(given.expected)
      expect(outstanding).toEqual(
        given.expected.filter((warning) => warning.kind === 'uncommitted'),
      )
      expect(warnings).toEqual(given.warnings)
    },
  )
}

test(
  [
    'given a recovered warning on the trace channel',
    'when it is parsed and rendered alongside the refusal it answered',
    'it should recognise recovery but render neither record as a standing warning',
  ].join(', '),
  () => {
    // given
    const payload = warningPayload(recovered)

    // when
    const parsed = warningFromPayload(payload)
    const actual = renderWarnings([uncommitted, recovered])

    // then
    expect(parsed).toEqual(recovered)
    expect(actual).toEqual([])
  },
)

test(
  [
    'given typedefs/warning::renderWarnings',
    'when a run raised one attribution warning and one failed commit',
    'it should keep the unexplained-change headline counting only the attribution kind',
  ].join(', '),
  () => {
    // given
    const given = [unexpected, uncommitted]

    // when
    const actual = renderWarnings(given)

    // then
    expect(actual).toContain('⚠ 1 unexplained change(s) during this run')
  },
)

test(
  [
    'given typedefs/warning::renderWarnings',
    'when a run raised a failed commit',
    'it should render it as its own block, naming what git could not land',
  ].join(', '),
  () => {
    // given
    const given = [unexpected, uncommitted]

    // when
    const actual = renderWarnings(given)

    // then
    expect(
      actual.some((line) => line.includes('commit(s) this run could not make')),
    ).toBe(true)
    expect(actual).toContain('  src/add.ts'.replace('  ', '    - '))
  },
)

test(
  [
    'given typedefs/warning::renderWarnings',
    'when a run raised only a failed commit',
    'it should print no unexplained-change headline at all',
  ].join(', '),
  () => {
    // given
    const given = [uncommitted]

    // when
    const actual = renderWarnings(given)

    // then
    expect(actual.some((line) => line.includes('unexplained change(s)'))).toBe(
      false,
    )
    expect(
      actual.some((line) => line.includes('commit(s) this run could not make')),
    ).toBe(true)
  },
)
