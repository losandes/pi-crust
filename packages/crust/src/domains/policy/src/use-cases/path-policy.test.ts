import { expect, test } from 'bun:test'
import { crustConfigSchema, renderWarnings } from '../../../../lib/contracts'
import { shippedConfig } from '../../../../testing/shipped-layer'
import type {
  TGoverned,
  TPathSettings,
  TRefusal,
  TToolCall,
} from './path-policy'
import {
  bashPaths,
  bashTokens,
  decidePath,
  governToolCall,
  pathsFromInput,
  refusalLine,
  refusalMessage,
  repoRelative,
} from './path-policy'

const settings = (overrides: Partial<TPathSettings> = {}): TPathSettings => ({
  repoRoot: '/repo',
  dataDir: '.pi-crust/data',
  handoffDir: '',
  protectedFiles: ['.pi-crust/config/', '.env*', '**/.env*'],
  protectedPolicy: { read: 'block', write: 'block' },
  ignoredPolicy: { read: 'warn', write: 'block' },
  ...overrides,
})

test(
  [
    'given the shipped access policy',
    'when an Activity attempts to write pi-crust.toml',
    'it should decide block before the call executes',
  ].join(', '),
  () => {
    // given
    const cfg = shippedConfig()
    const policy = settings({
      protectedFiles: cfg.defaults.protected_files,
      protectedPolicy: cfg.defaults.protected,
      ignoredPolicy: cfg.defaults.ignored,
    })
    // when
    const actual = decidePath({
      path: 'pi-crust.toml',
      intent: 'write',
      settings: policy,
      isIgnored: () => false,
    })
    // then
    expect(actual).toMatchObject({
      path: 'pi-crust.toml',
      reason: 'protected',
      verb: 'block',
    })
  },
)

const never = () => false

const cases = [
  { intent: 'read' as const, name: 'read' },
  { intent: 'write' as const, name: 'written' },
]

for (const { intent, name } of cases) {
  test(
    [
      'given use-cases/path-policy::decidePath',
      `when a protected path is about to be ${name}`,
      'it should be blocked, because an exposure cannot be undone afterwards',
    ].join(', '),
    () => {
      // given
      const given = settings()

      // when
      const actual = decidePath({
        path: '.env',
        intent,
        settings: given,
        isIgnored: never,
      })

      // then
      expect(actual).toEqual({
        path: '.env',
        intent,
        reason: 'protected',
        verb: 'block',
      })
    },
  )
}

test(
  [
    'given use-cases/path-policy::decidePath',
    'when an ordinary source file is reached for',
    'it should not be governed at all',
  ].join(', '),
  () => {
    // given
    const given = settings()

    // when
    const actual = decidePath({
      path: 'src/server.ts',
      intent: 'write',
      settings: given,
      isIgnored: never,
    })

    // then
    expect(actual.verb).toEqual('allow')
    expect(actual.reason).toEqual('ungoverned')
  },
)

test(
  [
    'given use-cases/path-policy::decidePath',
    'when a gitignored file is read and when one is written',
    'it should warn on the read and block the write',
  ].join(', '),
  () => {
    // given
    /*
     * Reading a generated file is ordinary work; writing one
     * produces work that is not in the repository, so no diff, no review and
     * no commit will ever show it.
     */
    const given = settings()

    // when
    const read = decidePath({
      path: 'dist/bundle.js',
      intent: 'read',
      settings: given,
      isIgnored: () => true,
    })
    const write = decidePath({
      path: 'dist/bundle.js',
      intent: 'write',
      settings: given,
      isIgnored: () => true,
    })

    // then
    expect(read.verb).toEqual('warn')
    expect(write.verb).toEqual('block')
  },
)

test(
  [
    'given use-cases/path-policy::decidePath',
    "when the path is this run's own handoff document under data_dir",
    'it should be ungoverned, even though git ignores it',
  ].join(', '),
  () => {
    // given
    /*
     * The run's record of itself is gitignored by design, and it is
     * where handoff documents, envelopes, prompts and raw output land. The
     * same exemption `writes:` already makes, for the same reason.
     */
    const given = settings()

    // when
    const actual = decidePath({
      path: '.pi-crust/data/sessions/abc/context_handoff/plan.md',
      intent: 'write',
      settings: given,
      isIgnored: () => true,
    })

    // then
    expect(actual.verb).toEqual('allow')
  },
)

test(
  [
    'given use-cases/path-policy::repoRelative',
    'when a tool call names a file by its absolute path',
    'it should be matched the way the policy spells it, from the root',
  ].join(', '),
  () => {
    // given
    // when
    const actual = repoRelative('/repo', '/repo/src/server.ts')

    // then
    expect(actual).toEqual('src/server.ts')
  },
)

const relativeCases = [
  { input: '..private/secret.txt', expected: '..private/secret.txt' },
  { input: '/repo/..private/secret.txt', expected: '..private/secret.txt' },
  { input: '..private', expected: '..private' },
  { input: '../outside/secret.txt', expected: '/outside/secret.txt' },
  { input: '..', expected: '/' },
  {
    input: '..private/../../outside/secret.txt',
    expected: '/outside/secret.txt',
  },
  { input: '/repo', expected: '/repo' },
]

for (const { input, expected } of relativeCases) {
  test(
    [
      'given use-cases/path-policy::repoRelative',
      `when normalising ${input}`,
      `it should return ${expected}`,
    ].join(', '),
    () => {
      // given
      const repoRoot = '/repo'

      // when
      const actual = repoRelative(repoRoot, input)

      // then
      expect(actual).toEqual(expected)
    },
  )
}

const protectedToolCases = [
  { toolName: 'read', path: '..private/secret.txt', intent: 'read' },
  { toolName: 'write', path: '/repo/..private/secret.txt', intent: 'write' },
  { toolName: 'edit', path: '..private/secret.txt', intent: 'write' },
  { toolName: 'read', path: '../..private/secret.txt', intent: undefined },
] as const

for (const { toolName, path, intent } of protectedToolCases) {
  test(
    [
      'given use-cases/path-policy::governToolCall',
      `when ${toolName} targets ${path}`,
      `it should ${intent ? 'block the protected descendant' : 'allow the external path'}`,
    ].join(', '),
    () => {
      // given
      const given = settings({ protectedFiles: ['..private/'] })
      const blocked: TGoverned['blocked'] = intent
        ? {
            path: '..private/secret.txt',
            intent,
            reason: 'protected',
            verb: 'block',
          }
        : undefined
      const expected: TGoverned = {
        refusals: blocked
          ? [{ tool: toolName, ...blocked, bestEffort: false }]
          : [],
        blocked,
        blockedVia: undefined,
      }

      // when
      const actual = governToolCall({
        call: { toolName, input: { path } },
        settings: given,
        canonicalOf: (path) => path,
        isIgnored: () => false,
      })

      // then
      expect(actual).toEqual(expected)
    },
  )
}

test(
  [
    'given use-cases/path-policy::pathsFromInput',
    'when the tool is one nobody classified',
    'it should govern nothing, rather than guess at an intent',
  ].join(', '),
  () => {
    // given — a guarantee that is only apparent is worse than none
    const given = { path: '.env' }

    // when
    const actual = pathsFromInput('fetch', given)

    // then
    expect(actual).toEqual([])
  },
)

test(
  [
    'given use-cases/path-policy::bashTokens',
    'when a shell command names a file',
    'it should offer the token, as the best effort it is',
  ].join(', '),
  () => {
    // given
    const given = 'cat .env | head -2'

    // when
    const actual = bashTokens(given)

    // then
    expect(actual).toContain('.env')
  },
)

const shellCases = [
  {
    name: 'a command that never changes directory',
    command: 'cat .env | head -2',
    expected: ['cat', '.env', 'head'],
  },
  {
    name: 'a git -C into another clone',
    command: 'git -C /clone check-ignore -v .pi-crust/data/x.md',
    expected: [
      'git',
      '/clone',
      '/clone/check-ignore',
      '/clone/.pi-crust/data/x.md',
    ],
  },
  {
    name: 'a git -C that is relative to the root',
    command: 'git -C apps status a.ts',
    expected: ['git', 'apps', 'apps/status', 'apps/a.ts'],
  },
  {
    name: 'a cd that moves every later segment',
    command: 'cd /clone && cat .env; ls dist',
    expected: [
      'cd',
      '/clone',
      '/clone/cat',
      '/clone/.env',
      '/clone/ls',
      '/clone/dist',
    ],
  },
  {
    name: 'a git -C that moves only its own segment',
    command: 'git -C /clone show a.ts && cat .env',
    expected: ['git', '/clone', '/clone/show', '/clone/a.ts', 'cat', '.env'],
  },
  {
    name: 'a cd to a directory the shell would expand',
    command: 'cd $HOME && cat .env',
    expected: ['cd', '$HOME', 'cat', '.env'],
  },
]

for (const { name, command, expected } of shellCases) {
  test(
    [
      'given use-cases/path-policy::bashPaths',
      `when the command is ${name}`,
      'it should resolve each token against the directory it runs from',
    ].join(', '),
    () => {
      // given
      const given = command

      // when
      const actual = bashPaths(given)

      // then
      expect(actual).toEqual(expected)
    },
  )
}

test(
  [
    'given use-cases/path-policy::governToolCall',
    "when a linked worktree's agent names the run's handoff through git -C",
    "it should not govern it, because it is the exempt data_dir and not the worktree's",
  ].join(', '),
  () => {
    // given
    /*
     * data_dir is `{primary_worktree}/.pi-crust/data`, so a
     * linked worktree's policy carries it as an absolute path in the primary
     * clone. The builder ran `git -C <primary clone> check-ignore` on the
     * handoff with a relative spelling, which used to be read from the
     * worktree and reported as the worktree's own ignored data directory.
     */
    const given = settings({
      repoRoot: '/worktree',
      dataDir: '/clone/.pi-crust/data',
      handoffDir: '/clone/.pi-crust/data/sessions/r1/context_handoff',
    })
    const call: TToolCall = {
      toolName: 'bash',
      input: {
        command:
          'git -C /clone check-ignore -v .pi-crust/data/sessions/r1/context_handoff/plan.md',
      },
    }

    // when
    const actual = governToolCall({
      call,
      settings: given,
      canonicalOf: (path) => path,
      isIgnored: (path) => path.includes('.pi-crust/data'),
    })

    // then
    expect(actual.refusals).toEqual([])
  },
)

test(
  [
    'given use-cases/path-policy::governToolCall',
    'when a shell command names a protected file',
    'it should refuse what it can see, and mark it as the best effort it is',
  ].join(', '),
  () => {
    // given
    const policy = settings({ protectedFiles: ['private/'] })

    // when
    const actual = governToolCall({
      call: { toolName: 'bash', input: { command: 'cat private/secret.txt' } },
      settings: policy,
      canonicalOf: (path) => path,
      isIgnored: never,
    })

    // then
    expect(actual.blocked?.path).toEqual('private/secret.txt')
    expect(actual.refusals).toEqual([
      {
        tool: 'bash',
        path: 'private/secret.txt',
        intent: 'read',
        reason: 'protected',
        verb: 'block',
        bestEffort: true,
      },
    ])
  },
)

test(
  [
    'given typedefs/config::crustConfigSchema',
    'when a config declares no path policy at all',
    'it should load the shipped defaults, which fail closed',
  ].join(', '),
  () => {
    // given
    // when
    const actual = crustConfigSchema.parse({})

    // then
    expect(actual.defaults.protected).toEqual({
      read: 'block',
      write: 'block',
    })
    expect(actual.defaults.ignored).toEqual({ read: 'warn', write: 'block' })
  },
)

test(
  [
    'given typedefs/config::crustConfigSchema',
    'when a config asks for a verb that is not one of the four',
    'it should refuse at load and name the ones that exist',
  ].join(', '),
  () => {
    // given — `revert` is the one this replaced, and it is not coming back
    const given = { defaults: { protected: { read: 'revert' } } }

    // when
    const actual = crustConfigSchema.safeParse(given)

    // then
    expect(actual.success).toEqual(false)
    expect(actual.error?.issues[0]?.message).toEqual(
      'revert is not a path policy. Use one of: block, stop, warn, allow.',
    )
  },
)

test(
  [
    'given typedefs/warning::renderWarnings',
    'when the path policy refused a call',
    'it should reach the same report every other warning does',
  ].join(', '),
  () => {
    // given
    const given = [
      {
        kind: 'refusal' as const,
        activities: ['build'],
        activityRunIds: ['run_01_build'],
        stage: 'implement',
        paths: ['block read of .env by read'],
        note: 'build reached 1 governed path(s)',
      },
    ]

    // when
    const actual = renderWarnings(given).join('\n')

    // then
    expect(actual).toContain('block read of .env by read')
    expect(actual).toContain('A blocked call never ran')
  },
)

test(
  [
    'given an ignored handoff directory outside data_dir',
    'when writing inside and outside that handoff directory',
    'it should exempt only the handoff document and govern the other ignored path',
  ].join(', '),
  () => {
    // given
    const policy = settings({ handoffDir: 'specs/this-run' })
    const decide = (path: string) =>
      decidePath({
        path,
        intent: 'write',
        settings: policy,
        isIgnored: () => true,
      })

    // when
    const inside = decide('/repo/specs/this-run/plan.md')
    const outside = decide('/repo/specs/other-run/plan.md')

    // then
    expect(inside).toMatchObject({ reason: 'ungoverned', verb: 'allow' })
    expect(outside).toMatchObject({
      reason: 'ignored',
      verb: policy.ignoredPolicy.write,
    })
  },
)

const canonicalLookup =
  (entries: Readonly<Record<string, string>>) =>
  (path: string): string =>
    entries[path] ?? path

for (const toolName of ['read', 'edit', 'write', 'multiedit']) {
  test(
    [
      'given an ordinary alias to a protected target',
      `when ${toolName} names the alias`,
      'it should block the target and retain the supplied name',
    ].join(', '),
    () => {
      // given
      const intent = toolName === 'read' ? 'read' : 'write'
      const blocked: TGoverned['blocked'] = {
        path: 'private/secret.txt',
        intent,
        reason: 'protected',
        verb: 'block',
      }

      // when
      const actual = governToolCall({
        call: { toolName, input: { path: 'public-alias.txt' } },
        settings: settings({ protectedFiles: ['private/'] }),
        isIgnored: never,
        canonicalOf: canonicalLookup({
          '/repo/public-alias.txt': '/repo/private/secret.txt',
        }),
      })

      // then
      expect(actual).toEqual({
        refusals: [{ tool: toolName, ...blocked, bestEffort: false }],
        blocked,
        blockedVia: 'public-alias.txt',
      })
    },
  )
}

for (const toolName of ['read', 'write']) {
  test(
    [
      'given an alias to an ignored target',
      `when ${toolName} names the alias`,
      'it should apply the ignored policy to the target',
    ].join(', '),
    () => {
      // given
      const intent = toolName === 'read' ? 'read' : 'write'
      const verb = toolName === 'read' ? 'warn' : 'block'
      const decision: NonNullable<TGoverned['blocked']> = {
        path: 'ignored/secret.txt',
        intent,
        reason: 'ignored',
        verb,
      }

      // when
      const actual = governToolCall({
        call: { toolName, input: { path: 'alias.txt' } },
        settings: settings({ protectedFiles: ['private/'] }),
        isIgnored: (path) => path.startsWith('ignored/'),
        canonicalOf: canonicalLookup({
          '/repo/alias.txt': '/repo/ignored/secret.txt',
        }),
      })

      // then
      expect(actual).toEqual({
        refusals: [{ tool: toolName, ...decision, bestEffort: false }],
        blocked: verb === 'block' ? decision : undefined,
        blockedVia: verb === 'block' ? 'alias.txt' : undefined,
      })
    },
  )
}

const canonicalCases: readonly Readonly<{
  name: string
  path: string
  dataDir?: string
  entries: Readonly<Record<string, string>>
  expected: readonly string[]
  via: string | undefined
}>[] = [
  {
    name: 'an alias inside data pointing out to a protected file',
    path: 'data/alias.txt',
    dataDir: 'data',
    entries: { '/repo/data/alias.txt': '/repo/private/secret.txt' },
    expected: ['private/secret.txt'],
    via: 'data/alias.txt',
  },
  {
    name: 'a canonical root and an ordinary file',
    path: 'ordinary.txt',
    entries: {
      '/repo': '/real/repo',
      '/repo/ordinary.txt': '/real/repo/ordinary.txt',
    },
    expected: [],
    via: undefined,
  },
  {
    name: 'a canonical root and a protected target',
    path: 'alias.txt',
    entries: {
      '/repo': '/real/repo',
      '/repo/alias.txt': '/real/repo/private/secret.txt',
    },
    expected: ['private/secret.txt'],
    via: 'alias.txt',
  },
  {
    name: 'a target outside the repository',
    path: 'alias.txt',
    entries: { '/repo/alias.txt': '/outside/secret.txt' },
    expected: [],
    via: undefined,
  },
  {
    name: 'a protected name and a protected target',
    path: 'private/alias.txt',
    entries: { '/repo/private/alias.txt': '/repo/private/secret.txt' },
    expected: ['private/alias.txt', 'private/secret.txt'],
    via: undefined,
  },
  {
    name: 'a protected name pointing into data',
    path: 'private/alias.txt',
    dataDir: 'data',
    entries: { '/repo/private/alias.txt': '/repo/data/result.txt' },
    expected: ['private/alias.txt'],
    via: undefined,
  },
]

for (const { name, path, dataDir, entries, expected, via } of canonicalCases) {
  test(
    [
      `given ${name}`,
      'when governing a structured read',
      'it should preserve the as-given ruling and add only governed canonical targets',
    ].join(', '),
    () => {
      // given
      const policy = settings({
        protectedFiles: ['private/'],
        dataDir: dataDir ?? 'run-data',
      })

      // when
      const actual = governToolCall({
        call: { toolName: 'read', input: { path } },
        settings: policy,
        isIgnored: never,
        canonicalOf: canonicalLookup(entries),
      })

      // then
      expect(actual.refusals.map((one) => one.path)).toEqual([...expected])
      expect(actual.blocked?.path).toBe(expected[0])
      expect(actual.blockedVia).toBe(via)
    },
  )
}

for (const path of [
  'data-link/result.txt',
  'handoff-link/plan.md',
  'ignored-data/result.txt',
  'ignored-handoff/plan.md',
]) {
  test(
    [
      'given data and handoff directories configured through links',
      `when writing ${path}`,
      'it should keep configured spellings exempt without lifting existing canonical-spelling refusals',
    ].join(', '),
    () => {
      // given
      const policy = settings({
        protectedFiles: ['private/'],
        dataDir: 'data-link',
        handoffDir: 'handoff-link',
      })
      const blocked: TGoverned['blocked'] = path.startsWith('ignored-')
        ? { path, intent: 'write', reason: 'ignored', verb: 'block' }
        : undefined
      const canonicalOf = (absolutePath: string): string =>
        absolutePath
          .replace(/^\/repo\/data-link(?=\/|$)/, '/repo/ignored-data')
          .replace(/^\/repo\/handoff-link(?=\/|$)/, '/repo/ignored-handoff')

      // when
      const actual = governToolCall({
        call: { toolName: 'write', input: { path } },
        settings: policy,
        isIgnored: () => true,
        canonicalOf,
      })

      // then
      expect(actual).toEqual({
        refusals: blocked
          ? [{ tool: 'write', ...blocked, bestEffort: false }]
          : [],
        blocked,
        blockedVia: undefined,
      })
    },
  )
}

test(
  [
    'given a resolver that maps every path to a protected target',
    'when governing a shell call',
    'it should leave shell inspection unchanged',
  ].join(', '),
  () => {
    // given
    const params = {
      call: {
        toolName: 'bash',
        input: { command: 'cat ordinary.txt private/secret.txt' },
      },
      settings: settings({ protectedFiles: ['private/'] }),
      isIgnored: never,
    }

    // when
    const actual = governToolCall({
      ...params,
      canonicalOf: () => '/repo/private/secret.txt',
    })
    const original = governToolCall({ ...params, canonicalOf: (path) => path })

    // then
    expect(actual).toEqual(original)
  },
)

for (const reason of ['protected', 'ignored'] as const) {
  test(
    [
      `given a ${reason} decision`,
      'when formatting it with and without an alias',
      'it should prefix only the aliased message and preserve the original message',
    ].join(', '),
    () => {
      // given
      const decision = {
        path: 'private/secret.txt',
        intent: 'read',
        reason,
        verb: 'block',
      } as const
      const original =
        reason === 'protected'
          ? "private/secret.txt is a protected path in this repository's " +
            'pi-crust.toml, and may not be read. Report this in your envelope rather than working around it.'
          : "private/secret.txt is gitignored, so it is not this repository's to read. Work on files the repository tracks, and say in your envelope what you needed."

      // when
      const direct = refusalMessage(decision)
      const linked = refusalMessage(decision, 'alias.txt')

      // then
      expect(direct).toBe(original)
      expect(linked).toBe(
        `alias.txt resolves through a symbolic link to private/secret.txt. ${original}`,
      )
    },
  )
}

test(
  [
    'given a refusal from a structured argument or a shell command',
    'when formatting it as a line',
    'it should name the verb, intent, path and tool and mark only the shell match best-effort',
  ].join(', '),
  () => {
    // given
    const refusal: TRefusal = {
      tool: 'read',
      path: 'private/secret.txt',
      intent: 'read',
      reason: 'protected',
      verb: 'block',
      bestEffort: false,
    }

    // when
    const structured = refusalLine(refusal)
    const shell = refusalLine({ ...refusal, tool: 'bash', bestEffort: true })

    // then
    expect(structured).toContain('block')
    expect(structured).toContain('read')
    expect(structured).toContain('private/secret.txt')
    expect(structured).not.toContain('best-effort')
    expect(shell).toContain('block')
    expect(shell).toContain('read')
    expect(shell).toContain('private/secret.txt')
    expect(shell).toContain('bash')
    expect(shell).toContain('best-effort')
  },
)
