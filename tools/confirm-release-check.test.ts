import { expect, mock, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { fail, succeed } from '@polyn/pi-crust-core/typedefs'
import {
  confirmRelease,
  liveProbe,
  liveRun,
  MAX_RELEASE_COMMITS,
  main,
  RELEASE_AUTHOR,
  type TCommit,
  type TReleaseProbe,
  type TRun,
} from './confirm-release-check'

type TFixtureCommit = Readonly<{
  commit: TCommit
  changed: readonly string[]
  files: Readonly<Record<string, string>>
}>

const manifest = (version: string, extra: Record<string, unknown> = {}) =>
  `${JSON.stringify({ name: '@polyn/pi-crust', version, ...extra }, undefined, 2)}\n`

const base: TFixtureCommit = {
  commit: {
    sha: 'base',
    author: 'dev@example.com',
    parents: ['root'],
    subject: 'feat: a',
  },
  changed: ['packages/crust/src/a.ts'],
  files: { 'packages/crust/package.json': manifest('0.2.1') },
}

const release = (
  sha: string,
  parent: string,
  overrides: Partial<TFixtureCommit> &
    Readonly<{ commit?: Partial<TCommit> }> = {},
): TFixtureCommit => ({
  changed: [
    'packages/crust/dist/runtime/cli.js',
    'packages/crust/package.json',
  ],
  files: { 'packages/crust/package.json': manifest('0.2.2') },
  ...overrides,
  commit: {
    sha,
    author: RELEASE_AUTHOR,
    parents: [parent],
    subject: 'chore(release): 0.2.2',
    ...overrides.commit,
  },
})

const probeOf = (
  commits: readonly TFixtureCommit[],
  passed: readonly string[],
): TReleaseProbe => {
  const find = (sha: string) => commits.find((one) => one.commit.sha === sha)
  return {
    passed: (sha) => succeed(passed.includes(sha)),
    commit: (sha) => {
      const found = find(sha)
      return found === undefined
        ? fail(new Error(`no ${sha}`))
        : succeed(found.commit)
    },
    changed: (sha) => succeed(find(sha)?.changed ?? []),
    show: (sha, path) => {
      const content = find(sha)?.files[path]
      return content === undefined
        ? fail(new Error(`no ${path}`))
        : succeed(content)
    },
  }
}

const confirmedCases = [
  {
    name: 'a commit check.yml passed on',
    commits: [base],
    released: 'base',
    expected: { checked: 'base', releases: [] },
  },
  {
    name: 'a release commit on a checked commit',
    commits: [base, release('r1', 'base')],
    released: 'r1',
    expected: { checked: 'base', releases: ['r1'] },
  },
  {
    name: 'two consecutive release commits on a checked commit',
    commits: [
      base,
      release('r1', 'base', {
        files: {
          'packages/crust/package.json': manifest('0.2.2'),
          'packages/skills/package.json': manifest('0.2.1'),
        },
      }),
      release('r2', 'r1', {
        changed: ['packages/skills/package.json'],
        files: { 'packages/skills/package.json': manifest('0.2.2') },
      }),
    ],
    released: 'r2',
    expected: { checked: 'base', releases: ['r2', 'r1'] },
  },
]

for (const { name, commits, released, expected } of confirmedCases) {
  test(
    [
      `given ${name}`,
      'when the release is confirmed',
      'it should name the checked commit and the release commits before it',
    ].join(', '),
    () => {
      // given
      const probe = probeOf(commits, ['base'])

      // when
      const actual = confirmRelease(probe)(released)

      // then
      expect(actual).toEqual(succeed(expected))
    },
  )
}

const refusedCases = [
  {
    name: 'an unchecked commit by a developer',
    commit: release('r1', 'base', { commit: { author: 'dev@example.com' } }),
    expected: `its author is dev@example.com, not ${RELEASE_AUTHOR}`,
  },
  {
    name: 'an unchecked commit with another subject',
    commit: release('r1', 'base', { commit: { subject: 'fix: b' } }),
    expected: 'its subject does not begin "chore(release): "',
  },
  {
    name: 'an unchecked merge commit',
    commit: release('r1', 'base', { commit: { parents: ['base', 'other'] } }),
    expected: 'it has 2 parents, not 1',
  },
  {
    name: 'an unchecked root commit',
    commit: release('r1', 'base', { commit: { parents: [] } }),
    expected: 'it has 0 parents, not 1',
  },
  {
    name: 'an unchecked commit changing source',
    commit: release('r1', 'base', {
      changed: ['packages/crust/dist/x.js', 'packages/crust/src/a.ts'],
    }),
    expected: 'it changes packages/crust/src/a.ts',
  },
  {
    name: 'an unchecked commit changing no files',
    commit: release('r1', 'base', { changed: [] }),
    expected: 'it changes no files',
  },
  {
    name: 'an unchecked commit changing a manifest dependency',
    commit: release('r1', 'base', {
      files: {
        'packages/crust/package.json': manifest('0.2.2', {
          dependencies: { zod: '9' },
        }),
      },
    }),
    expected: 'packages/crust/package.json changes a field other than version',
  },
  {
    name: 'an unchecked commit adding a manifest',
    commit: release('r1', 'base', {
      changed: ['packages/skills/package.json'],
      files: { 'packages/skills/package.json': manifest('0.2.2') },
    }),
    expected: 'packages/skills/package.json is added or removed',
  },
  {
    name: 'an unchecked commit writing a manifest that is not an object',
    commit: release('r1', 'base', {
      files: { 'packages/crust/package.json': '[]' },
    }),
    expected: 'packages/crust/package.json is not a JSON object',
  },
]

for (const { name, commit, expected } of refusedCases) {
  test(
    [
      `given ${name} on a checked commit`,
      'when the release is confirmed',
      'it should refuse and say why the commit is not a release commit',
    ].join(', '),
    () => {
      // given
      const probe = probeOf([base, commit], ['base'])

      // when
      const actual = confirmRelease(probe)('r1')

      // then
      expect(actual.status).toBe('error')
      expect(actual.status === 'error' && actual.error.message).toContain(
        `check.yml has not passed on a push of r1, and it is not a release commit: ${expected}`,
      )
    },
  )
}

test(
  [
    'given a release commit on a commit check.yml has not passed',
    'when the release is confirmed',
    'it should refuse and name the unchecked commit',
  ].join(', '),
  () => {
    // given
    const probe = probeOf([base, release('r1', 'base')], [])

    // when
    const actual = confirmRelease(probe)('r1')

    // then
    expect(actual.status === 'error' && actual.error.message).toStartWith(
      'check.yml has not passed on a push of base, and it is not a release commit',
    )
  },
)

test(
  [
    `given more than ${MAX_RELEASE_COMMITS} consecutive release commits`,
    'when the release is confirmed',
    'it should refuse rather than follow them further',
  ].join(', '),
  () => {
    // given
    const shas = Array.from(
      { length: MAX_RELEASE_COMMITS + 1 },
      (_, i) => `r${i + 1}`,
    )
    const chain = shas.map((sha, i) =>
      release(sha, i === 0 ? 'base' : `r${i}`, {
        changed: ['packages/crust/dist/x.js'],
      }),
    )
    const probe = probeOf([base, ...chain], ['base'])

    // when
    const actual = confirmRelease(probe)(shas.at(-1) ?? '')

    // then
    expect(actual.status === 'error' && actual.error.message).toContain(
      `more than ${MAX_RELEASE_COMMITS} release commits precede it`,
    )
  },
)

const unreadableCases = [
  {
    name: 'check runs',
    override: { passed: () => fail(new Error('gh down')) },
    expected: 'gh down',
  },
  {
    name: 'the commit',
    override: { commit: () => fail(new Error('no commit')) },
    expected: 'no commit',
  },
  {
    name: 'the changed paths',
    override: { changed: () => fail(new Error('no diff')) },
    expected: 'no diff',
  },
]

for (const { name, override, expected } of unreadableCases) {
  test(
    [
      `given ${name} cannot be read`,
      'when the release is confirmed',
      'it should settle with that failure',
    ].join(', '),
    () => {
      // given
      const probe = {
        ...probeOf([base, release('r1', 'base')], []),
        ...override,
      }

      // when
      const actual = confirmRelease(probe)('r1')

      // then
      expect(actual).toEqual(fail(new Error(expected)))
    },
  )
}

const captured = (probe: TReleaseProbe) => {
  const out = mock((_line: string) => undefined)
  const err = mock((_line: string) => undefined)
  return {
    deps: { probe, out, err },
    out: () => out.mock.calls.map(([line]) => line),
    err: () => err.mock.calls.map(([line]) => line),
  }
}

const mainCases = [
  {
    name: 'no commit',
    argv: [],
    status: 2,
    out: [],
    err: ['usage: confirm-release-check.ts <commit>'],
  },
  {
    name: 'two commits',
    argv: ['a', 'b'],
    status: 2,
    out: [],
    err: ['usage: confirm-release-check.ts <commit>'],
  },
  {
    name: 'a checked commit',
    argv: ['base'],
    status: 0,
    out: ['check.yml passed on a push of base'],
    err: [],
  },
  {
    name: 'a release commit on a checked commit',
    argv: ['r1'],
    status: 0,
    out: [
      'check.yml passed on a push of base; release commits r1 change only the distribution and manifest versions',
    ],
    err: [],
  },
  {
    name: 'an unchecked commit',
    argv: ['other'],
    status: 1,
    out: [],
    err: [
      '::error::no other; wait for check.yml, or fix it, then publish the release again',
    ],
  },
]

for (const { name, argv, status, out, err } of mainCases) {
  test(
    [
      `given ${name}`,
      'when the command runs',
      `it should exit ${status} and report it`,
    ].join(', '),
    () => {
      // given
      const run = captured(probeOf([base, release('r1', 'base')], ['base']))

      // when
      const actual = main(run.deps)(argv)

      // then
      expect(actual).toBe(status)
      expect(run.out()).toEqual(out)
      expect(run.err()).toEqual(err)
    },
  )
}

const ghCases = [
  {
    name: 'one successful push run',
    stdout: '1\n',
    status: 0,
    expected: succeed(true),
  },
  {
    name: 'no successful push run',
    stdout: '0\n',
    status: 0,
    expected: succeed(false),
  },
  {
    name: 'a gh failure',
    stdout: '',
    status: 1,
    expected: fail(
      new Error(
        'gh run list --repo o/r --workflow check.yml --commit abc --event push --status success --json databaseId --jq length failed: denied',
      ),
    ),
  },
]

for (const { name, stdout, status, expected } of ghCases) {
  test(
    [
      `given gh reports ${name}`,
      'when the live probe asks whether check.yml passed',
      'it should settle with the answer',
    ].join(', '),
    () => {
      // given
      const run: TRun = () => ({ status, stdout, stderr: 'denied\n' })

      // when
      const actual = liveProbe(run, 'o/r').passed('abc')

      // then
      expect(actual).toEqual(expected)
    },
  )
}

test(
  [
    'given git cannot read the repository',
    'when the live probe reads a commit and its changes',
    'it should settle with the git failure',
  ].join(', '),
  () => {
    // given
    const run: TRun = () => ({ status: 128, stdout: '', stderr: 'bad object' })
    const probe = liveProbe(run, 'o/r')

    // when
    const actual = [probe.commit('abc'), probe.changed('abc', 'def')]

    // then
    expect(actual.map((one) => one.status)).toEqual(['error', 'error'])
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a git repository with a release commit on a developer commit',
    'when the live probe reads the release commit',
    'it should report its author, parent, subject, changed paths and manifest',
  ].join(', '),
  () => {
    // given
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), 'crust-release-check-')),
    )
    using _cleanup = {
      [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true }),
    }
    const git = (
      env: Readonly<Record<string, string>>,
      ...args: readonly string[]
    ) =>
      spawnSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, ...env },
      })
    const as = (email: string) => ({
      GIT_AUTHOR_NAME: 'a',
      GIT_AUTHOR_EMAIL: email,
      GIT_COMMITTER_NAME: 'a',
      GIT_COMMITTER_EMAIL: email,
    })
    git({}, 'init', '-q')
    mkdirSync(join(root, 'packages/crust/dist'), { recursive: true })
    writeFileSync(join(root, 'packages/crust/package.json'), manifest('0.2.1'))
    git({}, 'add', '.')
    git(as('dev@example.com'), 'commit', '-q', '-m', 'feat: a')
    const parent = git({}, 'rev-parse', 'HEAD').stdout.trim()
    writeFileSync(join(root, 'packages/crust/package.json'), manifest('0.2.2'))
    writeFileSync(join(root, 'packages/crust/dist/cli.js'), 'x\n')
    git({}, 'add', '.')
    git(as(RELEASE_AUTHOR), 'commit', '-q', '-m', 'chore(release): 0.2.2')
    const sha = git({}, 'rev-parse', 'HEAD').stdout.trim()
    const run: TRun = (command, args) => {
      const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' })
      return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
      }
    }
    const probe = liveProbe(run, 'o/r')

    // when
    const actual = {
      commit: probe.commit(sha),
      changed: probe.changed(sha, parent),
      show: probe.show(sha, 'packages/crust/package.json'),
    }

    // then
    expect(actual).toEqual({
      commit: succeed({
        sha,
        author: RELEASE_AUTHOR,
        parents: [parent],
        subject: 'chore(release): 0.2.2',
      }),
      changed: succeed([
        'packages/crust/dist/cli.js',
        'packages/crust/package.json',
      ]),
      show: succeed(manifest('0.2.2')),
    })
  },
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a command that exits non-zero',
    'when it runs through the live runner',
    'it should return its status and output',
  ].join(', '),
  () => {
    // given
    const args = ['rev-parse', '--verify', 'no-such-ref-anywhere']

    // when
    const actual = liveRun('git', args)

    // then
    expect(actual.status).not.toBe(0)
    expect(actual.stderr).not.toBe('')
  },
)
