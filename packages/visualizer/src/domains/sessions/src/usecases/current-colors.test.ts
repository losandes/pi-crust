import { expect, test } from 'bun:test'
import {
  colorKeyOf,
  colorRequestsOf,
  currentColorOf,
  type TColorSubject,
} from './current-colors'

const subject = (overrides: Partial<TColorSubject> = {}): TColorSubject => ({
  run_id: 'run',
  workspace: 'main',
  repository_root: '/repo',
  workspace_root: '/tree',
  ...overrides,
})

for (const { name, session, expected } of [
  { name: 'a repository', session: subject(), expected: 'repository:/repo' },
  {
    name: 'only a tree',
    session: subject({ repository_root: undefined }),
    expected: 'tree:/tree',
  },
  {
    name: 'a blank repository',
    session: subject({ repository_root: '  ' }),
    expected: 'tree:/tree',
  },
  {
    name: 'no roots',
    session: subject({ repository_root: undefined, workspace_root: undefined }),
    expected: 'workspace:main',
  },
  {
    name: 'a null tree from the server',
    session: subject({
      repository_root: '',
      workspace_root: JSON.parse('null'),
    }),
    expected: 'workspace:main',
  },
  {
    name: 'blank roots',
    session: subject({ repository_root: ' ', workspace_root: ' ' }),
    expected: 'workspace:main',
  },
]) {
  test(
    [
      `given ${name}`,
      'when selecting the colour key',
      'it should use the first available directory tier',
    ].join(', '),
    () => {
      // given
      const input = session
      // when
      const actual = colorKeyOf(input)
      // then
      expect(actual).toBe(expected)
    },
  )
}

for (const { name, sessions, expected } of [
  {
    name: 'five runs in one repository',
    sessions: Array.from({ length: 5 }, (_, i) =>
      subject({ run_id: `run${i}` }),
    ),
    expected: [{ key: 'repository:/repo', workspace: 'main', runId: 'run0' }],
  },
  {
    name: 'two repositories in first appearance order',
    sessions: [
      subject({ repository_root: '/b' }),
      subject(),
      subject({ repository_root: '/b', run_id: 'later' }),
    ],
    expected: [
      { key: 'repository:/b', workspace: 'main', runId: 'run' },
      { key: 'repository:/repo', workspace: 'main', runId: 'run' },
    ],
  },
  {
    name: 'legacy runs in two trees',
    sessions: [
      subject({ repository_root: '', workspace_root: '/a' }),
      subject({ repository_root: '', workspace_root: '/b' }),
      subject({ repository_root: '', workspace_root: '/a' }),
    ],
    expected: [
      { key: 'tree:/a', workspace: 'main', runId: 'run' },
      { key: 'tree:/b', workspace: 'main', runId: 'run' },
    ],
  },
  {
    name: 'blank workspace and run before a usable run',
    sessions: [
      subject({ workspace: ' ' }),
      subject({ run_id: ' ' }),
      subject(),
    ],
    expected: [{ key: 'repository:/repo', workspace: 'main', runId: 'run' }],
  },
  { name: 'no runs', sessions: [], expected: [] },
]) {
  test(
    [
      `given ${name}`,
      'when building colour requests',
      'it should keep only the first usable run per key',
    ].join(', '),
    () => {
      // given
      const input = sessions
      // when
      const actual = colorRequestsOf(input)
      // then
      expect(actual).toEqual(expected)
    },
  )
}

const colorLookupCases: readonly Readonly<{
  name: string
  colors: Readonly<Record<string, string>>
  expected: string | undefined
}>[] = [
  { name: 'build', colors: { build: ' lime ' }, expected: 'lime' },
  { name: 'missing', colors: {}, expected: undefined },
  { name: 'blank', colors: { blank: '  ' }, expected: undefined },
  { name: 'constructor', colors: {}, expected: undefined },
]

for (const { name, colors, expected } of colorLookupCases) {
  test(
    [
      `given a colour lookup for ${name}`,
      'when reading an own non-blank colour',
      'it should return the trimmed colour or absence',
    ].join(', '),
    () => {
      // given
      const input = colors
      // when
      const actual = currentColorOf(input, name)
      // then
      expect(actual).toBe(expected)
    },
  )
}
