import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  TAgentConfig,
  TPiCrustConfig,
  TRun,
} from '../../../../lib/contracts'
import { crustConfigSchema } from '../../../../lib/contracts'
import {
  alwaysWritable,
  changedPaths,
  commitBreach,
  declaredBy,
  enforcePermissions,
  handoffDocument,
  matchesPattern,
  permitted,
  resolveWrites,
} from './enforce-permissions'

const configWith = (
  agents: ReadonlyArray<Partial<TAgentConfig> & Readonly<{ name: string }>>,
): TPiCrustConfig =>
  crustConfigSchema.parse({
    defaults: {
      protected_files: ['.pi-crust/config/', 'tools/release/*.ts'],
      data_dir: '.pi-crust/data',
    },
    agents: agents.map((agent) => ({
      prompts: '.',
      ...agent,
    })),
  })

const agentNamed = (cfg: TPiCrustConfig, name: string): TAgentConfig => {
  const agent = cfg.agents.find((candidate) => candidate.name === name)
  if (agent === undefined) {
    throw new Error(`test fixture has no agent ${name}`)
  }
  return agent
}

test(
  [
    'given use-cases/enforce-permissions::matchesPattern',
    'when the pattern uses a single star',
    'it should match within one segment and not across a slash',
  ].join(', '),
  () => {
    // given
    const pattern = 'tools/release/*.ts'

    // when
    const withinSegment = matchesPattern('tools/release/cut.ts', pattern)
    const acrossSlash = matchesPattern('tools/release/nested/cut.ts', pattern)

    // then
    expect(withinSegment).toEqual(true)
    expect(acrossSlash).toEqual(false)
  },
)

test(
  [
    'given use-cases/enforce-permissions::matchesPattern',
    'when the pattern ends in a slash',
    'it should be treated as a directory prefix',
  ].join(', '),
  () => {
    // given
    const pattern = 'specs/'

    // when
    const inside = matchesPattern('specs/a/b/c.md', pattern)
    const sibling = matchesPattern('specifications/a.md', pattern)

    // then
    expect(inside).toEqual(true)
    expect(sibling).toEqual(false)
  },
)

test(
  [
    'given use-cases/enforce-permissions::permitted',
    'when a read-only agent targets the session runtime',
    'it should be allowed to write its own report',
  ].join(', '),
  () => {
    // given
    const cfg = configWith([{ name: 'scout', writes: [] }])

    // when
    const actual = permitted(
      '.pi-crust/data/sessions/abc/context_handoff/findings.md',
      agentNamed(cfg, 'scout'),
      cfg,
    )

    // then
    expect(actual).toEqual(true)
  },
)

test(
  [
    'given use-cases/enforce-permissions::permitted',
    'when a read-only agent targets a repo file',
    'it should be refused',
  ].join(', '),
  () => {
    // given
    const cfg = configWith([{ name: 'scout', writes: [] }])

    // when
    const actual = permitted('src/server.ts', agentNamed(cfg, 'scout'), cfg)

    // then
    expect(actual).toEqual(false)
  },
)

test(
  [
    'given use-cases/enforce-permissions::permitted',
    'when an unrestricted agent targets a protected path',
    'it should be refused because it never named it',
  ].join(', '),
  () => {
    // given
    const cfg = configWith([{ name: 'builder', writes: ['*'] }])

    // when
    const protectedPath = permitted(
      '.pi-crust/config/example.toml',
      agentNamed(cfg, 'builder'),
      cfg,
    )
    const ordinaryPath = permitted(
      'src/server.ts',
      agentNamed(cfg, 'builder'),
      cfg,
    )

    // then
    expect(protectedPath).toEqual(false)
    expect(ordinaryPath).toEqual(true)
  },
)

test(
  [
    'given use-cases/enforce-permissions::permitted',
    'when an agent names a protected path in its own writes',
    'it should be unlocked for that agent only',
  ].join(', '),
  () => {
    // given
    const cfg = configWith([
      { name: 'maintainer', writes: ['.pi-crust/config/'] },
      { name: 'builder', writes: ['*'] },
    ])

    // when
    const unlocked = permitted(
      '.pi-crust/config/example.toml',
      agentNamed(cfg, 'maintainer'),
      cfg,
    )
    const stillBarred = permitted(
      '.pi-crust/config/example.toml',
      agentNamed(cfg, 'builder'),
      cfg,
    )

    // then
    expect(unlocked).toEqual(true)
    expect(stillBarred).toEqual(false)
  },
)

test(
  [
    'given use-cases/enforce-permissions::changedPaths',
    'when a path was dirty before and is clean after',
    'it should report the reversion as a change',
  ].join(', '),
  () => {
    // given
    const before = { 'src/a.ts': '3,1', 'src/b.ts': '1,0' }
    const after = { 'src/b.ts': '1,0', 'src/c.ts': 'untracked' }

    // when
    const actual = changedPaths(before, after)

    // then
    expect(actual).toEqual(['src/a.ts', 'src/c.ts'])
  },
)

test(
  [
    'given use-cases/enforce-permissions::resolveWrites',
    'when a pattern names the handoff directory by token',
    'it should become a path relative to the repository root',
  ].join(', '),
  () => {
    // given
    const given = ['{handoff}/review.md', 'specs/']

    // when
    const actual = resolveWrites(
      given,
      '/repo',
      '/repo/.pi-crust/data/sessions/abc/context_handoff',
    )

    // then
    expect(actual).toEqual([
      '.pi-crust/data/sessions/abc/context_handoff/review.md',
      'specs/',
    ])
  },
)

test(
  [
    'given use-cases/enforce-permissions::resolveWrites',
    'when the handoff directory sits outside the repository',
    'it should stay absolute, so no snapshot path can ever match it',
  ].join(', '),
  () => {
    // given
    const given = ['{handoff}/review.md']

    // when
    const actual = resolveWrites(given, '/repo', '/elsewhere/handoff')

    // then
    expect(actual).toEqual(['/elsewhere/handoff/review.md'])
  },
)

test(
  [
    'given use-cases/enforce-permissions::handoffDocument',
    'when an agent declares a handoff document among other paths',
    'it should name that document, so the prompt and the permission agree',
  ].join(', '),
  () => {
    // given
    const given = ['{handoff}/plan.md', 'specs/']

    // when
    const actual = handoffDocument(given, '/repo', '/repo/handoff')

    // then
    expect(actual).toEqual('handoff/plan.md')
  },
)

test(
  [
    'given use-cases/enforce-permissions::handoffDocument',
    'when an agent writes only repository paths',
    'it should name nothing rather than mistake a glob for its document',
  ].join(', '),
  () => {
    // given
    const given = ['**/*.test.ts', '**/tests/']

    // when
    const actual = handoffDocument(given, '/repo', '/repo/handoff')

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given use-cases/enforce-permissions::permitted',
    'when a path belongs to an activity running alongside this one',
    "it should be that activity's, because disjointness was checked at load",
  ].join(', '),
  () => {
    // given
    const cfg = configWith([
      { name: 'reviewer', writes: ['reviews/'] },
      { name: 'code-reviewer', writes: ['code-reviews/'] },
    ])

    // when
    const mine = permitted('reviews/x.md', agentNamed(cfg, 'reviewer'), cfg)
    const theirs = permitted(
      'code-reviews/x.md',
      agentNamed(cfg, 'reviewer'),
      cfg,
    )

    // then
    expect(mine).toEqual(true)
    expect(theirs).toEqual(false)
  },
)

test(
  [
    'given use-cases/enforce-permissions::commitBreach',
    'when an activity that was not committing moved HEAD',
    'it should be reported as a breach, like any other overstep',
  ].join(', '),
  () => {
    // given
    /*
     * No prompt asks an agent to commit, but a prompt is advice.
     * Without this check `--commit false` would stop the engine while
     * leaving an agent free to commit with `bash`, and the run would be
     * reported as having made no commits while carrying one.
     */
    const given = {
      tree: {},
      head: 'a'.repeat(40),
      committing: false,
    }

    // when
    const actual = commitBreach(given, {
      tree: {},
      head: 'b'.repeat(40),
      history: [],
    })
    const unchanged = commitBreach(given, {
      tree: {},
      head: given.head,
      history: [],
    })

    // then
    expect(unchanged).toEqual([])
    expect(actual).toHaveLength(1)
    expect(actual[0]).toContain('HEAD moved from aaaaaaa')
    expect(actual[0]).toContain('was not committing')
  },
)

test(
  [
    'given use-cases/enforce-permissions::commitBreach',
    'when the activity was the one committing',
    'it should say nothing, because the commit is what it was asked for',
  ].join(', '),
  () => {
    // given
    const given = { tree: {}, head: 'a'.repeat(40), committing: true }

    // when
    const actual = commitBreach(given, {
      tree: {},
      head: 'b'.repeat(40),
      history: [],
    })

    // then
    expect(actual).toEqual([])
  },
)

test(
  [
    'given use-cases/enforce-permissions::commitBreach',
    'when there is no history to have moved',
    'it should say nothing rather than invent a breach outside a repository',
  ].join(', '),
  () => {
    // given — '' is what a run outside a git repository records
    const given = { tree: {}, head: '', committing: false }

    // when
    const actual = commitBreach(given, {
      tree: {},
      head: 'b'.repeat(40),
      history: [],
    })

    // then
    expect(actual).toEqual([])
  },
)

test(
  [
    'given use-cases/enforce-permissions::commitBreach',
    'when the after snapshot has no history',
    'it should report no commit breach outside a repository',
  ].join(', '),
  () => {
    // given
    const before = { tree: {}, head: 'a'.repeat(40), committing: false }

    // when
    const actual = commitBreach(before, { tree: {}, head: '', history: [] })

    // then
    expect(actual).toEqual([])
  },
)

const runIn = (dir: string, cfg: TPiCrustConfig): TRun =>
  ({
    cfg,
    repoRoot: dir,
    vcsRoot: dir,
    contextHandoffDir: join(dir, '.pi-crust/data/sessions/abc/context_handoff'),
  }) as unknown as TRun

test(
  [
    'given an agent limited to reviews/',
    'when a tracked file changes and an untracked file appears outside its writes',
    'it should report both oversteps and leave both files exactly as they are',
  ].join(', '),
  () => {
    // given
    const dir = mkdtempSync(join(tmpdir(), 'crust-permissions-'))
    try {
      const cfg = configWith([{ name: 'reviewer', writes: ['reviews/'] }])
      const after = { 'README.md': '1,1', 'notes.md': 'untracked' }
      writeFileSync(join(dir, 'README.md'), 'changed while the run worked\n')
      writeFileSync(join(dir, 'notes.md'), 'mine\n')

      // when
      const actual = enforcePermissions(
        runIn(dir, cfg),
        agentNamed(cfg, 'reviewer'),
        { tree: {}, head: '', committing: false },
        { tree: after, head: '', history: [] },
      )

      // then
      expect(actual.overstepped).toEqual(['README.md', 'notes.md'])
      expect(readFileSync(join(dir, 'README.md'), 'utf8')).toEqual(
        'changed while the run worked\n',
      )
      expect(readFileSync(join(dir, 'notes.md'), 'utf8')).toEqual('mine\n')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given use-cases/enforce-permissions::declaredBy',
    'when a sibling says it writes anywhere',
    'it should own nothing, because ownership has to be narrower than permission',
  ].join(', '),
  () => {
    // given — an unrestricted neighbour would otherwise own the whole tree,
    // and this Activity would commit none of its own work
    const given = ['*']

    // when
    const actual = declaredBy('src/server.ts', given)

    // then
    expect(actual).toEqual(false)
  },
)

test(
  [
    'given use-cases/enforce-permissions::alwaysWritable',
    'when a handoff directory is passed',
    'it should grant it alongside data_dir, not instead of it',
  ].join(', '),
  () => {
    // given
    const cfg = crustConfigSchema.parse({
      defaults: { data_dir: '.pi-crust/data' },
    })

    // when
    const actual = alwaysWritable(cfg, 'specs/abc/')

    // then
    expect(actual).toEqual(['.pi-crust/data/', 'specs/abc/'])
  },
)

test(
  [
    'given an agent limited to reviews/ and a handoff directory outside data_dir',
    'when undeclared paths appear inside and outside the handoff directory',
    'it should report both as touched but only the outside path as an overstep',
  ].join(', '),
  () => {
    // given
    const cfg = configWith([{ name: 'reviewer', writes: ['reviews/'] }])
    const run = {
      ...runIn('/repo', cfg),
      contextHandoffDir: '/repo/specs/abc',
    }

    // when
    const actual = enforcePermissions(
      run,
      agentNamed(cfg, 'reviewer'),
      { tree: {}, head: '', committing: false },
      {
        tree: { 'specs/abc/plan.md': 'untracked', 'notes.md': 'untracked' },
        head: '',
        history: [],
      },
    )

    // then
    expect(actual.touched).toEqual(['notes.md', 'specs/abc/plan.md'])
    expect(actual.overstepped).toEqual(['notes.md'])
  },
)

for (const { name, writes, overstepped } of [
  { name: 'unrestricted writes', writes: ['*'], overstepped: [] },
  {
    name: 'a workspace-relative pattern matching the VCS-root-relative spelling',
    writes: ['.prodcontainer/spotify-gateway/*'],
    overstepped: ['/repo/.prodcontainer/spotify-gateway/Dockerfile'],
  },
]) {
  test(
    [
      `given a nested workspace and an agent with ${name}`,
      'when a new absolute path above the workspace appears in the snapshot',
      'it should report it as touched and judge permission relative to the workspace',
    ].join(', '),
    () => {
      // given
      const cfg = configWith([{ name: 'builder', writes }])
      const run = {
        ...runIn('/repo/workspace', cfg),
        vcsRoot: '/repo',
      }
      const path = '/repo/.prodcontainer/spotify-gateway/Dockerfile'

      // when
      const actual = enforcePermissions(
        run,
        agentNamed(cfg, 'builder'),
        { tree: {}, head: '', committing: true },
        { tree: { [path]: 'untracked' }, head: '', history: [] },
      )

      // then
      expect(actual.touched).toEqual([path])
      expect(actual.overstepped).toEqual(overstepped)
    },
  )
}

for (const scenario of [
  {
    name: 'an unauthorized commit outside writes',
    writes: ['reviews/'],
    committing: false,
    before: {},
    after: {},
    history: ['src/app.ts'],
    touched: ['src/app.ts'],
    overstepped: ['src/app.ts'],
    commits: 1,
  },
  {
    name: 'an authorized commit outside writes',
    writes: ['reviews/'],
    committing: true,
    before: {},
    after: {},
    history: ['src/app.ts'],
    touched: ['src/app.ts'],
    overstepped: ['src/app.ts'],
    commits: 0,
  },
  {
    name: 'an authorized commit inside writes',
    writes: ['reviews/'],
    committing: true,
    before: {},
    after: {},
    history: ['reviews/notes.md'],
    touched: ['reviews/notes.md'],
    overstepped: [],
    commits: 0,
  },
  {
    name: 'overlapping tree and history paths',
    writes: ['reviews/'],
    committing: false,
    before: { 'src/app.ts': '1,0' },
    after: { 'src/app.ts': '2,0' },
    history: ['src/b.ts', 'src/app.ts'],
    touched: ['src/app.ts', 'src/b.ts'],
    overstepped: ['src/app.ts', 'src/b.ts'],
    commits: 1,
  },
  {
    name: 'a sibling committing its declared path',
    writes: ['reviews/'],
    committing: false,
    before: {},
    after: {},
    history: ['code-reviews/theirs.md', 'reviews/mine.md'],
    touched: ['reviews/mine.md'],
    overstepped: [],
    commits: 1,
  },
  {
    name: 'a committed protected path with unrestricted writes',
    writes: ['*'],
    committing: true,
    before: {},
    after: {},
    history: ['.pi-crust/config/example.toml'],
    touched: ['.pi-crust/config/example.toml'],
    overstepped: ['.pi-crust/config/example.toml'],
    commits: 0,
  },
]) {
  test(
    [
      `given use-cases/enforce-permissions::enforcePermissions with ${scenario.name}`,
      'when history paths are supplied alongside the snapshots',
      'it should judge the sorted union with the existing ownership and protection rules',
    ].join(', '),
    () => {
      // given
      const cfg = configWith([
        { name: 'reviewer', writes: scenario.writes },
        { name: 'code-reviewer', writes: ['code-reviews/'] },
      ])

      // when
      const actual = enforcePermissions(
        runIn('/repo', cfg),
        agentNamed(cfg, 'reviewer'),
        {
          tree: scenario.before,
          head: 'a'.repeat(40),
          committing: scenario.committing,
        },
        {
          tree: scenario.after,
          head: 'b'.repeat(40),
          history: scenario.history,
        },
        [agentNamed(cfg, 'code-reviewer')],
      )

      // then
      expect(actual.touched).toEqual(scenario.touched)
      expect(actual.overstepped).toEqual(scenario.overstepped)
      expect(actual.committed).toHaveLength(scenario.commits)
      if (scenario.commits === 0) expect(actual.committed).toEqual([])
    },
  )
}

const GLOBSTAR_CASES = [
  { pattern: '**/*.ts', path: 'index.ts', expected: true },
  { pattern: '**/*.ts', path: 'src/index.ts', expected: true },
  { pattern: '**/*.ts', path: 'a/b/c.ts', expected: true },
  { pattern: '**/*.ts', path: 'index.tsx', expected: false },
  {
    pattern: 'packages/api/**/*.ts',
    path: 'packages/api/x.ts',
    expected: true,
  },
  {
    pattern: 'packages/api/**/*.ts',
    path: 'packages/api/a/b/x.ts',
    expected: true,
  },
  {
    pattern: 'packages/api/**/*.ts',
    path: 'packages/apix.ts',
    expected: false,
  },
  {
    pattern: 'packages/api/**/*.ts',
    path: 'packages/api2/x.ts',
    expected: false,
  },
  { pattern: '**/tests/**', path: 'tests/a.ts', expected: true },
  { pattern: '**/tests/**', path: 'mytests/a.ts', expected: false },
  { pattern: '**/tests/**', path: 'src/mytests/a.ts', expected: false },
  { pattern: '**/.env*', path: '.env', expected: true },
  { pattern: '**/.env*', path: 'a/.env.local', expected: true },
  { pattern: 'db/**', path: 'db/a/b', expected: true },
  { pattern: 'db/**', path: 'db', expected: false },
  { pattern: 'a**/c', path: 'ab/c', expected: true },
  { pattern: '**', path: 'anything/at/all', expected: true },
] as const

for (const scenario of GLOBSTAR_CASES) {
  test(
    [
      `given use-cases/enforce-permissions::matchesPattern with ${scenario.pattern}`,
      `when matching ${scenario.path}`,
      `it should return ${scenario.expected}`,
    ].join(', '),
    () => {
      // given
      const { path, pattern, expected } = scenario

      // when
      const actual = matchesPattern(path, pattern)

      // then
      expect(actual).toEqual(expected)
    },
  )
}
