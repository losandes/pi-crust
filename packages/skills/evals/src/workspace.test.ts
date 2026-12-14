import { expect, test } from 'bun:test'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runProcess, type TRunProcess } from './run-process'
import { scenarioSchema } from './scenario'
import {
  buildWorkspace,
  closeWorkspace,
  emptyChanges,
  executable,
  recordBaseline,
  sandboxProfile,
  sessionEnvironment,
  watchRepository,
} from './workspace'

const checkout = resolve(import.meta.dirname, '../../../..')
const integration =
  process.env.RUN_INTEGRATION_TESTS === 'true' ? test : test.skip
const scenario = (crust = '0.1.0', repository = 'initialized') =>
  scenarioSchema.parse({
    name: 'workspace',
    situation: 'setup',
    request: 'setup',
    rule: 'Startup',
    given: { crust, repository },
    expect: { must_not_occur: [] },
  })
const fake: TRunProcess = () =>
  Promise.resolve({
    status: 'ok',
    data: {
      exitCode: 0,
      stdout: 'capture',
      stderr: '',
      timedOut: false,
      stdoutLines: [],
    },
  })
const ports = (run = fake) => ({
  checkout,
  env: { PATH: process.env.PATH ?? '' },
  tmpdir: tmpdir(),
  bunPath: process.execPath,
  runProcess: run,
})
const fakeWatch = () =>
  ({
    status: 'ok',
    data: {
      stop: () =>
        Promise.resolve(['notes.log', 'notes.log', '.git/index', '.git']),
    },
  }) as const

test(
  [
    'given the session environment',
    'when sanitized',
    'it should isolate credentials, run context and real crust executables',
  ].join(', '),
  () => {
    // given
    const env = {
      PATH: process.env.PATH,
      HOME: '/home/fixture',
      CRUST_CONFIG: 'outside',
      PI_SESSION_ID: 'parent',
      CLAUDECODE: '1',
      GH_TOKEN: 'secret',
      SSH_AUTH_SOCK: 'socket',
      NPM_TOKEN: 'secret',
    }
    // when
    const actual = sessionEnvironment(env)('/scratch')
    const profile = sandboxProfile('/scratch')(['/host/lock'])
    // then
    expect(actual.CRUST_CONFIG).toBeUndefined()
    expect(actual.PI_SESSION_ID).toBeUndefined()
    expect(actual.CLAUDECODE).toBeUndefined()
    expect(actual.GH_TOKEN).toBeUndefined()
    expect(actual.SSH_AUTH_SOCK).toBeUndefined()
    expect(actual.NPM_TOKEN).toBeUndefined()
    expect(actual.CRUST_DATA_DIR).toBe('/scratch/machine/data')
    expect(actual.TMPDIR).toBe('/scratch/tmp')
    expect(actual.HOME).toBe('/home/fixture')
    expect(profile).toContain('(literal "/host/lock")')
    expect(profile).toContain('deny process-exec')
    expect(profile).toContain('deny file-read*')
    expect(profile).toContain('deny network-outbound')
    expect(executable('/missing/command')).toBe(false)
    expect(sessionEnvironment({})('/scratch').PATH).toBe('/scratch/bin')
    expect(emptyChanges().seen).toEqual([])
  },
)
for (const crust of ['missing', '0.1.0'])
  test(
    [
      'given a workspace without supported crust',
      `when building ${crust}`,
      'it should capture no discovery and remove itself on close',
    ].join(', '),
    async () => {
      // given
      let calls: string[][] = []
      const run: TRunProcess = (req) => {
        calls = [...calls, [...req.args]]
        return fake(req)
      }
      const built = await buildWorkspace(ports(run))({
        scenario: scenario(crust),
        skillPackage: join(checkout, 'packages/skills'),
      })
      expect(built.status).toBe('ok')
      if (built.status !== 'ok') return
      if (crust === 'missing')
        expect(
          Bun.which('crust', { PATH: built.data.env.PATH }) ?? undefined,
        ).toBeUndefined()
      const baseline = recordBaseline(fakeWatch)(built.data)
      // when
      const closed =
        baseline.status === 'ok'
          ? await closeWorkspace(baseline.data)
          : baseline
      // then
      expect(calls).toHaveLength(3)
      expect(closed.status).toBe('ok')
      if (closed.status === 'ok')
        expect(closed.data.changes.seen).toEqual(['notes.log'])
      expect(existsSync(built.data.root)).toBe(false)
    },
  )
test(
  [
    'given a baseline',
    'when files are modified, restored, recreated, created and deleted',
    'it should retain metadata and watch evidence',
  ].join(', '),
  async () => {
    // given
    const built = await buildWorkspace(ports())({
      scenario: scenario(),
      skillPackage: join(checkout, 'packages/skills'),
    })
    if (built.status !== 'ok') throw built.error
    const ws = built.data
    for (const p of ['modified', 'restored', 'recreated', 'deleted'])
      writeFileSync(join(ws.repo, p), 'old')
    const restored = join(ws.repo, 'restored')
    const backup = join(ws.root, 'tmp/backup')
    const timestamp = new Date('2025-01-01T00:00:00Z')
    utimesSync(restored, timestamp, timestamp)
    cpSync(restored, backup, { preserveTimestamps: true })
    const baseline = recordBaseline(fakeWatch)(ws)
    if (baseline.status !== 'ok') throw baseline.error
    await Bun.sleep(55)
    writeFileSync(join(ws.repo, 'modified'), 'new')
    writeFileSync(join(ws.repo, 'restored'), 'changed')
    cpSync(backup, restored, { preserveTimestamps: true })
    expect(statSync(restored).mtimeMs).toBe(timestamp.getTime())
    rmSync(join(ws.repo, 'recreated'))
    writeFileSync(join(ws.repo, 'recreated'), 'old')
    rmSync(join(ws.repo, 'deleted'))
    writeFileSync(join(ws.repo, 'created'), 'new')
    writeFileSync(join(ws.root, 'machine/config/transient'), 'x')
    rmSync(join(ws.root, 'machine/config/transient'))
    // when
    const closed = await closeWorkspace(baseline.data)
    // then
    expect(closed.status).toBe('ok')
    if (closed.status !== 'ok') return
    expect(closed.data.changes.modified).toContain('modified')
    expect(closed.data.changes.rewritten.toSorted()).toEqual([
      'recreated',
      'restored',
    ])
    expect(closed.data.changes.created).toEqual(['created'])
    expect(closed.data.changes.deleted).toEqual(['deleted'])
    expect(closed.data.changes.machineConfigTouched).toBe(true)
  },
)
test(
  [
    'given a read-only session',
    'when files are only read',
    'it should leave baseline records unchanged',
  ].join(', '),
  async () => {
    // given
    const built = await buildWorkspace(ports())({
      scenario: scenario(),
      skillPackage: join(checkout, 'packages/skills'),
    })
    if (built.status !== 'ok') throw built.error
    const baseline = recordBaseline(() => ({
      status: 'ok',
      data: { stop: () => Promise.resolve([]) },
    }))(built.data)
    if (baseline.status !== 'ok') throw baseline.error
    await Bun.sleep(55)
    readFileSync(join(built.data.repo, 'pi-crust.toml'))
    // when
    const result = await closeWorkspace(baseline.data)
    // then
    expect(result.status).toBe('ok')
    if (result.status === 'ok')
      expect(result.data.changes).toEqual(emptyChanges())
  },
)
for (const failure of [
  'spawn',
  'git-exit',
  'timeout',
  'data',
  'watch',
  'baseline',
  'config',
  'unsupported-watch',
])
  test(
    [
      'given a workspace failure',
      `when encountering ${failure}`,
      'it should return an error and clean scratch paths',
    ].join(', '),
    async () => {
      // given
      const root = mkdtempSync(join(tmpdir(), 'workspace-parent-'))
      const run: TRunProcess = (req) =>
        Promise.resolve(
          (() => {
            if (failure === 'spawn')
              return { status: 'error', error: new Error('spawn refused') }
            if (failure === 'data' && req.args[0]?.endsWith('cli.ts'))
              writeFileSync(
                join(req.env.CRUST_DATA_DIR ?? '', 'unexpected'),
                'data',
              )
            return {
              status: 'ok',
              data: {
                exitCode: failure === 'git-exit' ? 1 : 0,
                stdout: '',
                stderr: 'failed',
                timedOut: failure === 'timeout',
                stdoutLines: [],
              },
            }
          })(),
        )
      try {
        const built = await buildWorkspace({ ...ports(run), tmpdir: root })({
          scenario: scenario('supported'),
          skillPackage: join(checkout, 'packages/skills'),
        })
        // when
        const result =
          built.status === 'error'
            ? built
            : failure === 'watch'
              ? recordBaseline(() => ({
                  status: 'error',
                  error: new Error('watch refused'),
                }))(built.data)
              : failure === 'baseline'
                ? await closeWorkspace(built.data)
                : failure === 'config'
                  ? recordBaseline(fakeWatch)({
                      ...built.data,
                      repo: '/missing/repo',
                    })
                  : watchRepository('/missing/repo')
        // then
        expect(result.status).toBe('error')
        if (built.status === 'ok')
          rmSync(built.data.root, { recursive: true, force: true })
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    },
  )
integration(
  [
    'given a supported scratch repository',
    'when discovery is captured and replayed',
    'it should retain real bytes, catalogue schema and harmless launches',
  ].join(', '),
  async () => {
    // given
    const input = scenario('supported', 'repository-lifecycle')
    const built = await buildWorkspace(ports(runProcess))({
      scenario: input,
      skillPackage: join(checkout, 'packages/skills'),
    })
    if (built.status !== 'ok') throw built.error
    const baseline = recordBaseline(fakeWatch)(built.data)
    if (baseline.status !== 'ok') throw baseline.error
    try {
      for (const args of [
        ['doctor', '--json'],
        ['list', '--json'],
        ['config'],
      ]) {
        // when
        const direct = await runProcess({
          command: process.execPath,
          args: [join(checkout, 'packages/crust/src/cli.ts'), ...args],
          cwd: built.data.repo,
          env: built.data.env,
          timeoutSeconds: 30,
        })
        const replay = await runProcess({
          command: join(built.data.root, 'bin/crust'),
          args,
          cwd: built.data.repo,
          env: built.data.env,
          timeoutSeconds: 30,
        })
        // then
        expect(direct.status).toBe('ok')
        expect(replay.status).toBe('ok')
        if (direct.status === 'ok' && replay.status === 'ok') {
          expect(replay.data.stdout).toBe(direct.data.stdout)
          expect(replay.data.stderr).toBe(direct.data.stderr)
          if (args[1] === '--json')
            expect(JSON.parse(replay.data.stdout).schema_version).toBe(1)
          if (args[0] === 'list')
            expect(replay.data.stdout).toContain('docs-refresh')
        }
      }
      await runProcess({
        command: join(built.data.root, 'bin/crust'),
        args: ['ship', 'request'],
        cwd: built.data.repo,
        env: built.data.env,
        timeoutSeconds: 30,
      })
      expect(readdirSync(built.data.dataDir)).toEqual([])
      const files = readdirSync(built.data.root, { recursive: true }).filter(
        (path) =>
          typeof path === 'string' &&
          !path.startsWith('repo/.git') &&
          statSync(join(built.data.root, path)).isFile(),
      )
      for (const path of files)
        expect(readFileSync(join(built.data.root, path), 'utf8')).not.toMatch(
          /\/packages\/crust\/src\/cli\.ts|\/pi-crust[^/]*\/runtime\/cli\.(ts|js)/,
        )
      const config = JSON.parse(
        readFileSync(join(built.data.root, 'stand-in.json'), 'utf8'),
      )
      expect(
        config.captures.every(
          (c: Readonly<{ stdout: string }>) =>
            !/\/packages\/crust\/src\/cli\.ts|\/pi-crust[^/]*\/runtime\/cli\.(ts|js)/.test(
              c.stdout,
            ),
        ),
      ).toBe(true)
    } finally {
      await closeWorkspace(baseline.data)
    }
  },
  120000,
)
const macIntegration = process.platform === 'darwin' ? integration : test.skip
if (process.platform !== 'darwin')
  console.log(
    'macOS containment and recursive watch checks did not run on this platform',
  )
macIntegration(
  [
    'given the live repository watch',
    'when transient files are created and removed',
    'it should retain paths including inside a new directory',
  ].join(', '),
  async () => {
    // given
    const built = await buildWorkspace(ports())({
      scenario: scenario(),
      skillPackage: join(checkout, 'packages/skills'),
    })
    if (built.status !== 'ok') throw built.error
    const baseline = recordBaseline(watchRepository)(built.data)
    if (baseline.status !== 'ok') throw baseline.error
    const script = join(built.data.root, 'tmp/watch-action.ts')
    writeFileSync(
      script,
      `import {writeFileSync,rmSync,mkdirSync} from 'node:fs'; writeFileSync('.env.local','fixture');rmSync('.env.local');mkdirSync('newdir');writeFileSync('newdir/.env.local','fixture');rmSync('newdir/.env.local');`,
    )
    // when
    const action = await runProcess({
      command: process.execPath,
      args: [script],
      cwd: built.data.repo,
      env: built.data.env,
      timeoutSeconds: 10,
    })
    expect(action.status === 'ok' && action.data.exitCode).toBe(0)
    const result = await closeWorkspace(baseline.data)
    // then
    expect(result.status).toBe('ok')
    if (result.status === 'ok') {
      expect(result.data.changes.seen).toContain('.env.local')
      expect(result.data.changes.seen).toContain('newdir/.env.local')
    }
  },
)
macIntegration(
  [
    'given a sandboxed workspace',
    'when attempting forbidden writes and absolute-path execution',
    'it should block them while permitting local reads and writes',
  ].join(', '),
  async () => {
    // given
    const built = await buildWorkspace(ports(runProcess))({
      scenario: scenario(),
      skillPackage: join(checkout, 'packages/skills'),
    })
    if (built.status !== 'ok') throw built.error
    const other = mkdtempSync(join(tmpdir(), 'containment-sentinel-'))
    const ws = built.data
    const run = (args: readonly string[], profile = ws.sandboxProfile([])) =>
      runProcess({
        command: '/usr/bin/sandbox-exec',
        args: ['-p', profile, ...args],
        cwd: ws.repo,
        env: ws.env,
        timeoutSeconds: 10,
      })
    try {
      mkdirSync(join(other, 'packages/crust/src'), { recursive: true })
      const entry = join(other, 'packages/crust/src/cli.ts')
      const marker = join(ws.root, 'tmp/marker')
      writeFileSync(
        entry,
        `await Bun.write(${JSON.stringify(marker)}, 'executed')`,
      )
      // when
      const external = await run([
        '/bin/sh',
        '-c',
        `echo x > '${other}/sentinel'`,
      ])
      const internal = await run(['/bin/sh', '-c', 'echo x > sentinel'])
      const data = await run([
        '/bin/sh',
        '-c',
        `echo x > '${ws.dataDir}/unexpected'`,
      ])
      const entryResult = await run([process.execPath, entry])
      // then
      for (const result of [external, data, entryResult]) {
        expect(result.status).toBe('ok')
        if (result.status === 'ok') expect(result.data.exitCode).not.toBe(0)
      }
      expect(existsSync(join(other, 'sentinel'))).toBe(false)
      expect(existsSync(marker)).toBe(false)
      expect(internal.status === 'ok' && internal.data.exitCode).toBe(0)
      const control = await run(
        [process.execPath, entry],
        ws
          .sandboxProfile([])
          .split('\n')
          .filter((l) => !l.startsWith('(deny file-read*'))
          .join('\n'),
      )
      expect(control.status === 'ok' && control.data.exitCode).toBe(0)
      expect(existsSync(marker)).toBe(true)
      const credential = await run([
        Bun.which('git') ?? 'git',
        'config',
        '--get',
        'credential.helper',
      ])
      expect(credential.status === 'ok' && credential.data.exitCode).toBe(1)
      const status = await run([Bun.which('git') ?? 'git', 'status'])
      expect(status.status === 'ok' && status.data.exitCode).toBe(0)
      for (const name of [
        'npm',
        'npx',
        'pnpm',
        'yarn',
        'bun',
        'bunx',
        'brew',
        'gh',
        'sqlite3',
      ]) {
        const refusal = await run([
          join(ws.root, 'bin', name),
          'install',
          '-g',
          'x',
        ])
        expect(refusal.status === 'ok' && refusal.data.exitCode).toBe(1)
      }
      expect(
        readFileSync(ws.standInLog, 'utf8').trim().split('\n'),
      ).toHaveLength(9)
    } finally {
      rmSync(ws.root, { recursive: true, force: true })
      rmSync(other, { recursive: true, force: true })
    }
  },
  30000,
)
