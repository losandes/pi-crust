import { expect, test } from 'bun:test'
import type { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  crustRuntime,
  isInboxKind,
  isSafeSegment,
  NO_RUNTIME,
  ownRuntimeFor,
  refuseUnlessAuthorised,
  runCrust,
  runWorkingTree,
  sessionDir,
  startConsult,
  startRun,
  startupFailure,
  TOKEN_HEADER,
} from './writes.ts'

/**
 * A fake `spawn` that records every call rather than starting a real
 * process (1.3.7, 1.4.2) \u2014 the function under test receives this in place
 * of `node:child_process`'s own `spawn`, which is exactly what the injected
 * parameter exists for.
 */
type TFakeChild = Readonly<{
  pid: number
  stdout: EventEmitter
  stderr: EventEmitter
  unref: () => void
}>

type TSpawnCall = Readonly<{
  command: string
  args: readonly string[]
  options: Readonly<Record<string, unknown>>
  child: TFakeChild
}>

/**
 * The environment a spawn was given. `options` is an untyped bag, so the read
 * is a cast either way; defaulting to `{}` keeps a missing call from throwing
 * a TypeError in place of the assertion that would have reported it.
 */
const envOf = (call: TSpawnCall | undefined): Record<string, string> =>
  (call?.options.env ?? {}) as Record<string, string>

const spawnSpy = (): Readonly<{
  calls: readonly TSpawnCall[]
  spawnChild: typeof spawn
}> => {
  let calls: readonly TSpawnCall[] = []
  const spawnChild = ((
    command: string,
    args: readonly string[],
    options: Record<string, unknown>,
  ) => {
    const child: TFakeChild = {
      pid: 4242,
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      unref: () => {},
    }
    calls = [...calls, { command, args, options, child }]
    return child
  }) as unknown as typeof spawn
  return {
    // A getter rather than returning the array by value: each call captures
    // the current snapshot, so a test sees every call made up to the point
    // it reads `calls`, not just the empty array this closure started with.
    get calls() {
      return calls
    },
    spawnChild,
  }
}

/**
 * A stamped tree, as an install leaves one: config, data, and NO runtime.
 *
 * The runtime ships with the package, so a server that resolves an entry
 * point relative to the repository resolves it to nothing — which is what
 * every write action in this UI was doing.
 */
const stampedTree = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'crust-writes-'))
  mkdirSync(join(root, '.pi-crust', 'data'), { recursive: true })
  return root
}

for (const layout of [
  'package',
  'checkout-root',
  'former-layout',
  'empty',
] as const) {
  test(
    [
      `given a ${layout} home`,
      'when locating the CLI',
      'it should accept only the CLI package directory',
    ].join(', '),
    () => {
      // given
      const home = mkdtempSync(join(tmpdir(), 'crust-layout-'))
      const entry =
        layout === 'package'
          ? 'src/cli.ts'
          : layout === 'checkout-root'
            ? 'packages/crust/src/cli.ts'
            : layout === 'former-layout'
              ? 'runtime/cli.ts'
              : undefined
      try {
        if (entry !== undefined) {
          mkdirSync(join(home, entry, '..'), { recursive: true })
          writeFileSync(join(home, entry), '')
        }
        // when
        const actual = crustRuntime({ CRUST_HOME: home })
        // then
        expect(actual).toBe(
          layout === 'package' ? join(home, 'src') : undefined,
        )
      } finally {
        rmSync(home, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given source and built servers',
    'when locating their own CLI',
    'it should follow each package layout',
  ].join(', '),
  () => {
    // given
    const source = '/repo/packages/visualizer/server'
    const built = '/pkg/apps/visualizer/server'
    // when
    const sourceRuntime = ownRuntimeFor(source, '.ts')
    const builtRuntime = ownRuntimeFor(built, '.js')
    // then
    expect(sourceRuntime).toBe('/repo/packages/crust/src')
    expect(builtRuntime).toBe('/pkg/runtime')
  },
)

/** A linked CLI package is identified by its source entry. */
const packageTree = (): string => {
  const home = mkdtempSync(join(tmpdir(), 'crust-home-'))
  mkdirSync(join(home, 'src', 'lifecycles'), { recursive: true })
  writeFileSync(join(home, 'src', 'cli.ts'), '')
  return home
}

for (const mode of [
  'success',
  'refused',
  'signal',
  'error',
  'throw',
  'missing',
] as const)
  test(
    [
      'given a command invocation',
      `when runCrust sees ${mode}`,
      'it should collect output and preserve the exit verdict without detaching',
    ].join(', '),
    async () => {
      // given
      using f = treeFixture()
      const root = f.track(stampedTree())
      const home = f.track(packageTree())
      const lifecycle = new EventEmitter()
      const child = {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        on: lifecycle.on.bind(lifecycle),
      }
      let called:
        | Readonly<{
            command: string
            argv: readonly string[]
            options: Readonly<Record<string, unknown>>
          }>
        | undefined
      const spawnChild = ((
        command: string,
        argv: readonly string[],
        options: Readonly<Record<string, unknown>>,
      ) => {
        called = { command, argv, options }
        if (mode === 'throw') throw new Error('spawn failed')
        return child
      }) as unknown as typeof spawn
      const argv = [
        'resume',
        'one',
        '--decision',
        'answer',
        '--detach',
        '--',
        '-context',
      ]
      // when
      const pending = runCrust(
        dbOf(root),
        root,
        argv,
        f.withHome(mode === 'missing' ? root : home),
        spawnChild,
      )
      if (!['throw', 'missing'].includes(mode)) {
        child.stdout.emit('data', Buffer.from('out'))
        child.stderr.emit('data', Buffer.from('err'))
        if (mode === 'error') lifecycle.emit('error', new Error('spawn failed'))
        else
          lifecycle.emit(
            'close',
            mode === 'success' ? 0 : mode === 'signal' ? undefined : 2,
          )
      }
      const result = await pending
      // then
      expect(result).toEqual(
        mode === 'missing'
          ? { ok: false, code: -1, output: NO_RUNTIME }
          : ['throw', 'error'].includes(mode)
            ? { ok: false, code: -1, output: 'spawn failed' }
            : {
                ok: mode === 'success',
                code: mode === 'success' ? 0 : mode === 'signal' ? -1 : 2,
                output: 'outerr',
              },
      )
      if (mode !== 'missing') {
        expect(called?.command).toBe(process.execPath)
        expect(called?.argv).toEqual([join(home, 'src', 'cli.ts'), ...argv])
        expect(called?.options).toMatchObject({
          cwd: root,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            CRUST_DB: dbOf(root),
            CRUST_DATA_DIR: join(root, '.pi-crust', 'data'),
          },
        })
      }
    },
  )

const dbOf = (root: string): string =>
  join(root, '.pi-crust', 'data', 'crust.db')

/**
 * Temporary trees, removed between tests.
 *
 * A Set rather than an array being pushed into: what this holds is a set of
 * paths to delete, and emptying it is one operation rather than a splice.
 */
const treeFixture = () => {
  const created = new Set<string>()
  const track = (path: string): string => {
    created.add(path)
    return path
  }
  const withHome = (
    home?: string,
  ): Readonly<Record<string, string | undefined>> =>
    home === undefined
      ? { HOME: '/nonexistent/crust-home', CRUST_HOME: track(stampedTree()) }
      : { HOME: '/nonexistent/crust-home', CRUST_HOME: home }
  return {
    track,
    withHome,
    [Symbol.dispose]: () => {
      for (const path of created) rmSync(path, { recursive: true, force: true })
    },
  }
}

test(
  [
    'given an own runtime',
    'when the override is unset',
    'it should resolve the injected package',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const home = _fixture.track(packageTree())
    // when
    const actual = crustRuntime({}, join(home, 'src'))
    // then
    expect(actual).toBe(join(home, 'src'))
  },
)

test(
  [
    'given the server package',
    'when the override is blank',
    'it should locate its own runtime',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    // when
    const actual = crustRuntime({ CRUST_HOME: '  ' })
    // then
    expect(actual?.endsWith('/src')).toBe(true)
    expect(existsSync(join(actual ?? '', 'cli.ts'))).toBe(true)
  },
)

test(
  [
    'given server/writes::crustRuntime',
    'when CRUST_HOME is set',
    'it should win, because that is the repair when the package moves',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const home = _fixture.track(packageTree())
    const root = _fixture.track(stampedTree())

    // when
    const actual = crustRuntime({ ..._fixture.withHome(home), HOME: root })

    // then
    expect(actual).toBe(join(home, 'src'))
  },
)

test(
  [
    'given server/writes::crustRuntime',
    'when nothing says where pi-crust is',
    'it should be undefined rather than a path that cannot exist',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const root = _fixture.track(stampedTree())

    // when
    const actual = crustRuntime({ ..._fixture.withHome(), HOME: root })

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given server/writes::startRun',
    'when the runtime cannot be found',
    'it should hand back no run id, so nothing is told to watch for one',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const root = _fixture.track(stampedTree())

    // when
    const actual = startRun(
      dbOf(root),
      root,
      'sdlc',
      'add a /health endpoint',
      [],
      _fixture.withHome(),
    )

    // then
    expect(actual.run_id).toBe('')
    expect(actual.reason).toBe(NO_RUNTIME)
  },
)

test(
  [
    'given server/writes::startConsult',
    'when the runtime is found',
    "it should spawn ask.ts with the run id, activity and question, in the run's tree (1.3.3)",
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const home = _fixture.track(packageTree())
    const root = _fixture.track(stampedTree())
    const spy = spawnSpy()
    const { spawnChild } = spy

    // when
    const actual = startConsult(
      dbOf(root),
      root,
      'a1b2c3d4',
      'plan',
      'ask',
      'why did this fail?',
      _fixture.withHome(home),
      spawnChild,
    )

    // then
    expect(actual.started).toBe(true)
    expect(spy.calls[0]?.args).toEqual([
      join(home, 'src/cli.ts'),
      'ask',
      'a1b2c3d4',
      'plan',
      'why did this fail?',
    ])
    expect(spy.calls[0]?.options.cwd).toBe(root)
    expect(spy.calls[0]?.options.detached).toBe(true)
    expect(envOf(spy.calls[0]).CRUST_DB).toBe(dbOf(root))

    spy.calls[0]?.child.stdout.emit('data', 'stdout line\n')
    spy.calls[0]?.child.stderr.emit('data', 'stderr line\n')
    const logged = readFileSync(actual.log, 'utf8')
    expect(logged).toContain('stdout line')
    expect(logged).toContain('stderr line')
  },
)

test(
  [
    'given server/writes::startRun',
    'when the runtime is found',
    'it should spawn run.ts with the lifecycle, prompt, minted run id and extra args, carrying CRUST_DB (1.3.3)',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const home = _fixture.track(packageTree())
    const root = _fixture.track(stampedTree())
    const spy = spawnSpy()
    const { spawnChild } = spy
    const env = { ..._fixture.withHome(home), CRUST_DB: dbOf(root) }

    // when
    const actual = startRun(
      dbOf(root),
      root,
      'sdlc',
      'add a /health endpoint',
      ['--name', 'health'],
      env,
      spawnChild,
    )

    // then
    expect(actual.run_id).not.toBe('')
    expect(spy.calls[0]?.command).toBe(process.execPath)
    expect(spy.calls[0]?.args).toEqual([
      join(home, 'src/cli.ts'),
      'run',
      'add a /health endpoint',
      '--lifecycle',
      'sdlc',
      '--run-id',
      actual.run_id,
      '--name',
      'health',
    ])
    expect(spy.calls[0]?.options.cwd).toBe(root)
    expect(spy.calls[0]?.options.detached).toBe(true)
    expect(envOf(spy.calls[0]).CRUST_DB).toBe(dbOf(root))

    spy.calls[0]?.child.stdout.emit('data', 'stdout line\n')
    spy.calls[0]?.child.stderr.emit('data', 'stderr line\n')
    const logged = readFileSync(actual.log, 'utf8')
    expect(logged).toContain('stdout line')
    expect(logged).toContain('stderr line')
  },
)

test(
  [
    'given server/writes::isSafeSegment',
    'when the value is alphanumeric with dashes and underscores',
    'it should accept it as a path segment',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    // when
    const actual = isSafeSegment('a1b2_c3-d4')

    // then
    expect(actual).toBe(true)
  },
)

test(
  [
    'given server/writes::isSafeSegment',
    'when the value carries a path separator',
    'it should refuse it',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    // when
    const actual = isSafeSegment('../etc/passwd')

    // then
    expect(actual).toBe(false)
  },
)

test(
  [
    'given server/writes::isSafeSegment',
    'when the value is longer than 64 characters',
    'it should refuse it',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const value = 'a'.repeat(65)

    // when
    const actual = isSafeSegment(value)

    // then
    expect(actual).toBe(false)
  },
)

/**
 * Borrow `process.env.CRUST_TOKEN` for the duration of `run`, then restore
 * whatever was there before — `refuseUnlessAuthorised` reads it directly
 * rather than through an injected parameter, so this is the only seam a
 * test has. Centralised here rather than repeated per test, matching
 * `packages/crust/src/commands/approve/index.test.ts`'s own pattern for borrowing an environment
 * variable: one assignment, one ignore, one reason.
 */
const withCrustToken = async (
  value: string | undefined,
  run: () => void | Promise<void>,
): Promise<void> => {
  const before = process.env.CRUST_TOKEN
  if (value === undefined) {
    delete process.env.CRUST_TOKEN
  } else {
    // biome-ignore lint/plugin/no-object-mutation: process.env is the external API refuseUnlessAuthorised reads through
    process.env.CRUST_TOKEN = value
  }
  try {
    await run()
  } finally {
    if (before === undefined) {
      delete process.env.CRUST_TOKEN
    } else {
      // biome-ignore lint/plugin/no-object-mutation: restoring the environment this test borrowed
      process.env.CRUST_TOKEN = before
    }
  }
}

test(
  [
    'given server/writes::refuseUnlessAuthorised',
    'when CRUST_TOKEN is not set',
    'it should refuse with 503, fail-closed',
  ].join(', '),
  async () => {
    await withCrustToken(undefined, async () => {
      // given
      const req = new Request('http://localhost/api/writes')

      // when
      const actual = refuseUnlessAuthorised(req)

      // then
      expect(actual?.status).toBe(503)
      const body = (await actual?.json()) as { error: string }
      expect(body.error).toContain('CRUST_TOKEN')
    })
  },
)

test(
  [
    'given server/writes::refuseUnlessAuthorised',
    'when the header matches CRUST_TOKEN',
    'it should return undefined, meaning the caller may write',
  ].join(', '),
  async () => {
    await withCrustToken('s3cret', () => {
      // given
      const req = new Request('http://localhost/api/writes', {
        headers: { [TOKEN_HEADER]: 's3cret' },
      })

      // when
      const actual = refuseUnlessAuthorised(req)

      // then
      expect(actual).toBeUndefined()
    })
  },
)

test(
  [
    'given server/writes::refuseUnlessAuthorised',
    'when the header does not match CRUST_TOKEN',
    'it should refuse with 401',
  ].join(', '),
  async () => {
    await withCrustToken('s3cret', async () => {
      // given
      const req = new Request('http://localhost/api/writes', {
        headers: { [TOKEN_HEADER]: 'wrong' },
      })

      // when
      const actual = refuseUnlessAuthorised(req)

      // then
      expect(actual?.status).toBe(401)
      const body = (await actual?.json()) as { error: string }
      expect(body.error).toBe('unauthorised')
    })
  },
)

test(
  [
    'given server/writes::startupFailure',
    'when only spawn.log carries content',
    'it should read it back',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const root = _fixture.track(stampedTree())
    const dir = sessionDir(dbOf(root), 'a1b2c3d4')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'spawn.log'), 'refused: no such Activity\n')

    // when
    const actual = startupFailure(dbOf(root), 'a1b2c3d4')

    // then
    expect(actual).toBe('refused: no such Activity')
  },
)

test(
  [
    'given server/writes::startupFailure',
    'when spawn.log and resume.log both carry content',
    'it should join them and keep only the last 12 lines',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const root = _fixture.track(stampedTree())
    const dir = sessionDir(dbOf(root), 'a1b2c3d4')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'spawn.log'), 'refused: no such Activity\n')
    writeFileSync(join(dir, 'resume.log'), 'line\n'.repeat(20))

    // when
    const actual = startupFailure(dbOf(root), 'a1b2c3d4')

    // then — spawn.log's one line plus resume.log's 20 is 21, so the oldest
    // lines (spawn.log's) fall off the trailing slice(-12)
    expect(actual?.split('\n')).toHaveLength(12)
    expect(actual).not.toContain('refused: no such Activity')
  },
)

test(
  [
    'given server/writes::startupFailure',
    'when neither log exists',
    'it should be undefined',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const root = _fixture.track(stampedTree())

    // when
    const actual = startupFailure(dbOf(root), 'a1b2c3d4')

    // then
    expect(actual).toBeUndefined()
  },
)

test(
  [
    'given server/writes::isInboxKind',
    'when the value is one of steer, follow_up or abort',
    'it should accept it',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    // when
    // then
    expect(isInboxKind('steer')).toBe(true)
    expect(isInboxKind('follow_up')).toBe(true)
    expect(isInboxKind('abort')).toBe(true)
  },
)

test(
  [
    'given server/writes::isInboxKind',
    'when the value is not a recognised kind',
    'it should refuse it',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    // when
    // then
    expect(isInboxKind('nonsense')).toBe(false)
    expect(isInboxKind(42)).toBe(false)
  },
)

test(
  [
    'given server/writes::startConsult',
    'when the runtime cannot be found',
    'it should refuse and say so (1.3.5)',
  ].join(', '),
  () => {
    using _fixture = treeFixture()
    // given
    const root = _fixture.track(stampedTree())

    // when
    const actual = startConsult(
      dbOf(root),
      root,
      'a1b2c3d4',
      'plan',
      'ask',
      'why?',
      _fixture.withHome(),
    )

    // then
    expect(actual.started).toBe(false)
    expect(actual.reason).toBe(NO_RUNTIME)
  },
)

for (const mode of ['recorded', 'fallback', 'gone', 'invalid'] as const) {
  test(
    [
      `given a working tree lookup with ${mode}`,
      'when a viewer action is requested',
      'it should use only an existing recorded or invocation working directory',
    ].join(', '),
    () => {
      using _fixture = treeFixture()
      // given
      const root = _fixture.track(stampedTree())
      const missing = join(root, 'missing')
      writeFileSync(
        join(root, 'invocation.json'),
        mode === 'invalid'
          ? 'broken'
          : JSON.stringify({ cwd: mode === 'gone' ? missing : root }),
      )
      // when
      const actual = runWorkingTree(mode === 'recorded' ? root : missing, root)
      // then
      expect(actual).toBe(
        mode === 'recorded' || mode === 'fallback' ? root : undefined,
      )
    },
  )
}

for (const path of [
  undefined,
  ['owner', 'repo'],
  ['group', 'subgroup', 'project'],
]) {
  test(
    [
      `given a run in ${path?.join('/') ?? 'flat'} layout`,
      'when reading and writing its session files',
      'it should keep every file in the recorded run directory',
    ].join(', '),
    async () => {
      // given
      const { claimRunDirectory, sessionsDirIn } = await import(
        '@polyn/pi-crust-core/run-directories'
      )
      const root = mkdtempSync(join(tmpdir(), 'visualizer-placement-'))
      const dbPath = join(root, 'crust.db')
      const id = 'placement'
      try {
        if (path)
          expect(
            claimRunDirectory({ dbPath, sessionsDir: sessionsDirIn(root) })(
              id,
              path,
            ).status,
          ).toBe('ok')
        const dir = join(root, 'sessions', ...(path ?? []), id)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'spawn.log'), 'startup reason')
        // when
        const actual = sessionDir(dbPath, id)
        // then
        expect(sessionDir(dbPath, id)).toBe(dir)
        expect(actual).toBe(dir)
        expect(startupFailure(dbPath, id)).toBe('startup reason')
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given a registry, flat id and deterministic mint',
    'when minting a visualizer run id',
    'it should skip both previously used ids',
  ].join(', '),
  async () => {
    // given
    const { claimRunDirectory, sessionsDirIn } = await import(
      '@polyn/pi-crust-core/run-directories'
    )
    const { freshRunId } = await import('./writes')
    const root = mkdtempSync(join(tmpdir(), 'visualizer-mint-'))
    const dbPath = join(root, 'crust.db')
    try {
      expect(
        claimRunDirectory({ dbPath, sessionsDir: sessionsDirIn(root) })(
          'registered',
          ['owner', 'repo'],
        ).status,
      ).toBe('ok')
      mkdirSync(join(root, 'sessions', 'flat'), { recursive: true })
      const candidates = ['registered', 'flat', 'fresh']
      let cursor = 0
      // when
      const actual = freshRunId(dbPath, () => candidates[cursor++] ?? 'fresh')
      // then
      expect(actual).toBe('fresh')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)

for (const refused of [false, true]) {
  test(
    [
      'given startRun with a fixed placement',
      `when claiming with overlap=${refused}`,
      'it should spawn only after a successful claim in that placement',
    ].join(', '),
    async () => {
      // given
      const { sessionsDirIn, registeredRepositoryPath } = await import(
        '@polyn/pi-crust-core/run-directories'
      )
      const root = mkdtempSync(join(tmpdir(), 'visualizer-start-placement-'))
      const runtime = join(root, 'src')
      const dbPath = join(root, 'crust.db')
      mkdirSync(runtime)
      writeFileSync(join(runtime, 'cli.ts'), '')
      const spy = spawnSpy()
      try {
        if (refused) {
          mkdirSync(join(root, 'sessions', 'owner'), { recursive: true })
        }
        // when
        const actual = startRun(
          dbPath,
          root,
          'sdlc',
          'request',
          [],
          { CRUST_HOME: root },
          spy.spawnChild,
          () => ['owner', 'repo'],
        )
        // then
        if (refused) {
          expect(actual).toMatchObject({
            run_id: '',
            pid: undefined,
            log: '',
            reason: expect.stringContaining('belongs to run'),
          })
          expect(spy.calls).toHaveLength(0)
        } else {
          expect(actual.log).toBe(
            join(root, 'sessions', 'owner', 'repo', actual.run_id, 'spawn.log'),
          )
          expect(
            registeredRepositoryPath({
              dbPath,
              sessionsDir: sessionsDirIn(root),
            })(actual.run_id),
          ).toEqual(['owner', 'repo'])
          expect(spy.calls).toHaveLength(1)
          expect(existsSync(actual.log)).toBe(true)
        }
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
}
