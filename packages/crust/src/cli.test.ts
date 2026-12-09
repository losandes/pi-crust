import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SKIP_INTEGRATION } from '@polyn/pi-crust-core/testing'
import { liveCliDeps, main, type TCliDeps } from './cli'
import { COMMANDS } from './commands'
import { renderUsage } from './commands/_args/render-usage'
import { runArgSpec } from './commands/_args/run-args'
import { resumeArgv } from './domains/runs'
import { createTracer } from './domains/trace'

const PACKAGE = resolve(import.meta.dir, '..')
const CLI = join(PACKAGE, 'src/cli.ts')

// Allow subprocess startup and task retries under parallel suite load.
const INTEGRATION_TIMEOUT_MS = 20_000

const fixture = () => {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'crust-cli-')))
  const root = join(scratch, 'repo')
  const home = join(scratch, 'home')
  const machine = join(scratch, 'machine')
  for (const dir of [root, home, machine]) mkdirSync(dir)
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    CRUST_MACHINE_CONFIG: machine,
    PI_PATH: join(scratch, 'no-pi'),
  }
  const invoke = (
    args: readonly string[],
    cwd = root,
    extra: Readonly<Record<string, string>> = {},
  ) =>
    spawnSync('bun', [CLI, ...args], {
      cwd,
      env: { ...env, ...extra },
      encoding: 'utf8',
    })
  const git = () =>
    expect(spawnSync('git', ['init', '-q'], { cwd: root, env }).status).toBe(0)
  return {
    scratch,
    root,
    home,
    machine,
    env,
    invoke,
    git,
    [Symbol.dispose]: () => rmSync(scratch, { recursive: true, force: true }),
  }
}

for (const repository of [false, true]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${repository ? 'a fresh Git repository' : 'a directory outside Git'}`,
      'when crust --version runs',
      'it should print the package version without creating files',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      if (repository) f.git()
      const { version } = JSON.parse(
        readFileSync(join(PACKAGE, 'package.json'), 'utf8'),
      )
      // when
      const result = f.invoke(['--version'])
      // then
      expect(result.status).toBe(0)
      expect(result.stdout).toBe(`${version}\n`)
      expect(result.stderr).toBe('')
      expect(readdirSync(f.root)).toEqual(repository ? ['.git'] : [])
      expect(existsSync(join(f.home, '.pi-crust/data'))).toBe(false)
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

for (const argv of [
  [],
  ['default'],
  ['help', 'run'],
  ['help', 'two words'],
  ['frobnicate'],
  ['approve'],
  ['run', 'anything', '--activities', 'scout'],
  ['ship', 'do something'],
  ['sessions'],
] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given outside Git`,
      `when crust ${argv.join(' ')}`,
      `it should list help or refuse without files`,
    ].join(', '),
    () => {
      // given
      using f = fixture()
      // when
      const result = f.invoke(argv)
      // then
      const allowed =
        argv.length === 0 ||
        argv[0] === 'default' ||
        (argv[0] === 'help' && argv[1] === 'run')
      expect(result.status).toBe(allowed ? 0 : 2)
      if (argv.length === 0 || argv[0] === 'default')
        for (const doc of COMMANDS) expect(result.stdout).toContain(doc.summary)
      if (argv[0] === 'help' && argv[1] === 'two words')
        expect(result.stderr).toContain('"two words"')
      if (argv[0] === 'frobnicate') {
        expect(result.stderr).toContain('frobnicate')
        expect(result.stderr).toContain('crust help')
      }
      if (argv[0] === 'approve') {
        expect(result.stderr).toContain('unknown command')
      }
      if (argv[0] === 'ship') expect(result.stderr).toContain('crust ship:')
      if (['run', 'ship', 'sessions'].includes(argv[0] ?? '')) {
        expect(result.stderr).toContain('git init')
        expect(result.stderr).toContain('crust init')
      }
      expect(readdirSync(f.root)).toEqual([])
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

for (const name of ['gh-issue', 'ship', 'ship-plan', 'ship-outcome']) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${name} inside a fresh Git repository`,
      'when help or invalid input is requested',
      'it should report usage or conflicts without starting a run',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.git()
      // when
      const missing = f.invoke([name])
      const conflict = f.invoke([name, 'x', '--lifecycle', 'bugfix'])
      const activities = f.invoke([name, 'x', '--activities', 'plan,build'])
      const help = f.invoke(['help', name])
      // then
      expect(missing.status).toBe(2)
      expect(missing.stderr).toContain('a request or an import is required')
      expect(missing.stderr).toContain(`usage: crust ${name} [`)
      expect(conflict.status).toBe(2)
      expect(conflict.stderr).toContain('conflicts with this command')
      expect(activities.status).toBe(2)
      expect(activities.stderr).toContain('cannot both be given')
      expect(help.status).toBe(0)
      expect(help.stdout).toContain(
        renderUsage(
          COMMANDS.find((command) => command.name === name) ??
            (COMMANDS[0] as NonNullable<(typeof COMMANDS)[0]>),
        ).replace('usage: ', ''),
      )
      expect(readdirSync(f.root)).toEqual(['.git'])
      expect(existsSync(join(f.home, '.pi-crust/data'))).toBe(false)
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

const lifecycle = (name: string) =>
  `[lifecycles.${name}]\nstages = [{ name = "look", serial = ["scout"] }]\n`

test.skipIf(SKIP_INTEGRATION)(
  [
    'given repository and machine catalogues',
    'when listing from a child or outside Git',
    'it should select the correct layers',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    f.git()
    writeFileSync(join(f.root, 'pi-crust.toml'), lifecycle('repo_probe'))
    writeFileSync(
      join(f.machine, 'crust.lifecycles.toml'),
      lifecycle('machine_probe'),
    )
    const child = join(f.root, 'a/b')
    mkdirSync(child, { recursive: true })
    const outside = join(f.scratch, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'pi-crust.toml'), lifecycle('stray_probe'))
    // when
    const root = f.invoke(['list'])
    const nested = f.invoke(['list'], child)
    const external = f.invoke(['list'], outside)
    // then
    expect(root.status).toBe(0)
    expect(nested.status).toBe(0)
    expect(nested.stdout).toBe(root.stdout)
    expect(root.stdout).toContain('repo_probe')
    expect(external.status).toBe(0)
    expect(external.stdout).toContain('machine_probe')
    expect(external.stdout).not.toContain('stray_probe')
  },
  INTEGRATION_TIMEOUT_MS,
)

for (const repository of [true, false]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given fresh repository ${repository}`,
      `when init starts in a child directory`,
      `it should stamp the right root`,
    ].join(', '),
    () => {
      // given
      using f = fixture()
      if (repository) f.git()
      const cwd = repository ? join(f.root, 'child') : f.root
      mkdirSync(cwd, { recursive: true })
      // when
      const result = f.invoke(['init'], cwd)
      // then
      expect(result.status).toBe(0)
      expect(existsSync(join(f.root, 'pi-crust.toml'))).toBe(true)
      if (!repository)
        expect(readdirSync(f.root).toSorted()).toEqual([
          '.env.pi-crust.example',
          'pi-crust.toml',
        ])
      expect(result.stdout).toContain('crust demo')
      expect(result.stdout).toContain('crust sessions')
      expect(result.stdout).toContain('crust observe')
      expect(result.stdout).toContain('pi-crust.toml')
      expect(result.stdout).toContain('docs/config.md')
      if (repository) expect(readdirSync(cwd)).toEqual([])
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

for (const argv of [['init'], ['init', '--refresh'], ['update']]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given an unconfigured Git repository',
      `when crust ${argv.join(' ')}`,
      'it should create both project templates',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.git()
      const exclude = readFileSync(join(f.root, '.git/info/exclude'))
      // when
      const result = f.invoke(argv)
      // then
      expect(result.status).toBe(0)
      expect(
        readdirSync(f.root)
          .filter((name) => name !== '.git')
          .toSorted(),
      ).toEqual(['.env.pi-crust.example', 'pi-crust.toml'])
      expect(readFileSync(join(f.root, '.git/info/exclude'))).toEqual(exclude)
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

for (const argv of [['init'], ['init', '--refresh'], ['update']]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      'given an earlier setup with repository-owned files',
      `when crust ${argv.join(' ')}`,
      'it should preserve repository files and refresh the template-owned example',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.git()
      const files = [
        ['pi-crust.toml', '# repository settings\r\n'],
        ['.gitignore', 'dist/\n\n# crust runtime\n.pi-crust/data/\n'],
        ['.env.pi-crust.example', 'KEY=repository\r\n'],
      ] as const
      for (const [path, bytes] of files)
        writeFileSync(join(f.root, path), bytes)
      const before = readdirSync(f.root).toSorted()
      // when
      const result = f.invoke(argv)
      // then
      expect(result.status).toBe(0)
      expect(readdirSync(f.root).toSorted()).toEqual(before)
      for (const [path, bytes] of files)
        expect(readFileSync(join(f.root, path), 'utf8')).toBe(
          path === '.env.pi-crust.example'
            ? readFileSync(
                join(
                  import.meta.dir,
                  '../templates/project/env.pi-crust.example',
                ),
                'utf8',
              )
            : bytes,
        )
      const notices = result.stdout
        .split('\n')
        .filter((line) => line.includes('.env.pi-crust.example'))
      expect(notices).toHaveLength(1)
      expect(notices[0]).toContain('~ ')
      expect(result.stdout).toContain(
        'replaced: 1 file(s) — template-owned and out of date',
      )
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

for (const [kind, argv] of [
  ['team', ['init']],
  ['team', ['init', '--refresh']],
  ['earlier', ['init']],
  ['earlier', ['update']],
] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${kind} recipes and existing package records`,
      `when crust ${argv.join(' ')}`,
      'it should preserve their bytes',
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.git()
      const recipes =
        kind === 'team'
          ? 'test:\n    echo team-owned\r\n'
          : 'set positional-arguments\n\ncrust *ARGS:\n    @bun "$(cat .pi-crust/data/pi-crust-home)/src/cli.ts" {{ARGS}}\n'
      const files = [
        [join(f.root, 'justfile'), recipes],
        [join(f.home, '.pi-crust/pi-crust-home'), '/previous/package\n'],
        [join(f.root, '.pi-crust/data/pi-crust-home'), '/gone/stale/package\n'],
      ] as const
      mkdirSync(join(f.home, '.pi-crust'), { recursive: true })
      mkdirSync(join(f.root, '.pi-crust/data'), { recursive: true })
      for (const [path, bytes] of files) writeFileSync(path, bytes)
      // when
      const result = f.invoke(argv)
      // then
      expect(result.status).toBe(0)
      for (const [path, bytes] of files)
        expect(readFileSync(path, 'utf8')).toBe(bytes)
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

for (const local of [true, false]) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${local ? 'repository' : 'machine'} history`,
      `when refreshed`,
      `it should preserve configuration sessions and documents`,
    ].join(', '),
    () => {
      // given
      using f = fixture()
      f.git()
      const config = local
        ? '[defaults]\ndata_dir = "{primary_worktree}/.pi-crust/data"\n# edited\n'
        : '# team owned\n'
      writeFileSync(join(f.root, 'pi-crust.toml'), config)
      const data = local
        ? join(f.root, '.pi-crust/data')
        : join(f.home, '.pi-crust/data')
      const tracer = createTracer(
        join(data, 'crust.db'),
        join(data, 'events.jsonl'),
      )
      const ids = local ? ['one', 'two'] : ['one', 'two', 'three']
      for (const id of ids) {
        tracer.sessionStart(id, 'tester', 'test')
        tracer.sessionRequest(id, `request ${id}`)
        mkdirSync(join(data, 'sessions', id), { recursive: true })
        writeFileSync(join(data, 'sessions', id, 'notes.md'), `valuable ${id}`)
      }
      tracer.close()
      const before = f.invoke(['sessions'])
      // when
      const refreshed = f.invoke(local ? ['update'] : ['init', '--refresh'])
      const after = f.invoke(['sessions'])
      // then
      expect(before.status).toBe(0)
      expect(refreshed.status).toBe(0)
      expect(after.status).toBe(0)
      expect(after.stdout).toBe(before.stdout)
      expect(after.stdout.trim().split('\n')).toHaveLength(ids.length)
      expect(readFileSync(join(f.root, 'pi-crust.toml'), 'utf8')).toBe(config)
      for (const id of ids)
        expect(
          readFileSync(join(data, 'sessions', id, 'notes.md'), 'utf8'),
        ).toBe(`valuable ${id}`)
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

for (const mode of ['env', 'local', 'shell'] as const) {
  test.skipIf(SKIP_INTEGRATION)(
    [
      `given ${mode} port settings`,
      `when config starts beneath the files`,
      `it should respect precedence`,
    ].join(', '),
    () => {
      // given
      using f = fixture()
      writeFileSync(join(f.root, '.env'), 'CRUST_BE_PORT=4700\n')
      if (mode !== 'env')
        writeFileSync(join(f.root, '.env.local'), 'CRUST_BE_PORT=4800\n')
      const cwd = join(f.root, 'child')
      mkdirSync(cwd)
      // when
      const result = f.invoke(
        ['config'],
        cwd,
        mode === 'shell' ? { CRUST_BE_PORT: '4900' } : {},
      )
      // then
      expect(result.status).toBe(0)
      expect(result.stdout).toContain(
        mode === 'shell' ? '4900' : mode === 'local' ? '4800' : '4700',
      )
      expect(result.stdout).toContain('env')
    },
    INTEGRATION_TIMEOUT_MS,
  )
}

test.skipIf(SKIP_INTEGRATION)(
  [
    'given another checkout and invalid and self overrides',
    'when invoked',
    'it should delegate exactly once or refuse',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    const other = join(f.scratch, 'other')
    mkdirSync(join(other, 'src'), { recursive: true })
    writeFileSync(
      join(other, 'src/cli.ts'),
      'console.log("marker", JSON.stringify(process.argv.slice(2))); process.exit(5)',
    )
    // when
    const delegated = f.invoke(['help', 'x'], f.root, { CRUST_HOME: other })
    const own = f.invoke(['help'])
    const self = f.invoke(['list'], f.root, { CRUST_HOME: PACKAGE })
    const invalid = f.invoke(['list'], f.root, { CRUST_HOME: f.scratch })
    const checkout = join(f.scratch, 'checkout')
    mkdirSync(join(checkout, 'packages/crust/src'), { recursive: true })
    writeFileSync(
      join(checkout, 'packages/crust/src/cli.ts'),
      'throw new Error("must not run")',
    )
    const refusedRoot = f.invoke(['list'], f.root, { CRUST_HOME: checkout })
    // then
    expect(delegated.status).toBe(5)
    expect(delegated.stdout).toContain('marker ["help","x"]')
    expect(own.status).toBe(0)
    expect(own.stdout).toContain('set pi-crust up in this repository')
    expect(self.status).toBe(0)
    expect(self.stdout).toBe(f.invoke(['list']).stdout)
    expect(invalid.status).toBe(2)
    expect(invalid.stderr).toContain('CRUST_HOME')
    expect(invalid.stderr).toContain(f.scratch)
    expect(invalid.stdout).toBe('')
    expect(refusedRoot.status).toBe(2)
    expect(refusedRoot.stdout).toBe('')
    expect(refusedRoot.stderr.trim()).toBe(
      `crust: CRUST_HOME names ${checkout}, which holds no pi-crust CLI package: ${checkout}/src/cli.ts does not exist. CRUST_HOME names a CLI package directory, which is packages/crust in a checkout.`,
    )
  },
  INTEGRATION_TIMEOUT_MS,
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given a waiting trace',
    'when reported through crust',
    'it should preserve exit status three',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    f.git()
    const data = join(f.home, '.pi-crust/data')
    const tracer = createTracer(
      join(data, 'crust.db'),
      join(data, 'events.jsonl'),
    )
    tracer.sessionStart('waiting', 'tester', 'test')
    tracer.sessionRequest('waiting', 'request')
    tracer.sessionWaiting('waiting')
    tracer.close()
    // when
    const result = f.invoke(['report', 'waiting'])
    // then
    expect(result.status).toBe(3)
    expect(result.stdout).toContain('waiting')
  },
  INTEGRATION_TIMEOUT_MS,
)

test.skipIf(SKIP_INTEGRATION)(
  [
    'given the bin entry',
    'when linked into scratch directories',
    'it should run help outside the clone',
  ].join(', '),
  () => {
    // given
    using f = fixture()
    const install = join(f.scratch, 'bun-install')
    mkdirSync(install)
    const env = { PATH: process.env.PATH, HOME: f.home, BUN_INSTALL: install }
    const manifest = JSON.parse(
      readFileSync(join(PACKAGE, 'package.json'), 'utf8'),
    )
    // when
    const linked = spawnSync('bun', ['link'], {
      cwd: PACKAGE,
      env,
      encoding: 'utf8',
    })
    const bin = join(install, 'bin/crust')
    // then
    expect(manifest.bin.crust).toBe('src/cli.ts')
    expect(readFileSync(CLI, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env bun')
    expect(statSync(CLI).mode & 0o111).not.toBe(0)
    expect(linked.status).toBe(0)
    expect(realpathSync(bin)).toBe(realpathSync(CLI))
    const result = spawnSync('crust', ['help'], {
      cwd: f.root,
      env: {
        ...f.env,
        BUN_INSTALL: install,
        PATH: `${install}/bin:${process.env.PATH}`,
      },
      encoding: 'utf8',
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('set pi-crust up in this repository')
  },
  INTEGRATION_TIMEOUT_MS,
)

import {
  restoreTerminal,
  silenceTerminal,
  terminalOutput,
} from '@polyn/pi-crust-core/testing'
import { z } from 'zod'
import { defineArgs } from './commands/_args/arg-specs'
import { defineCommand, type TRunnableCommand } from './commands/_args/command'

const depsFor = (overrides: Partial<TCliDeps> = {}): TCliDeps => ({
  ...liveCliDeps,
  env: {},
  cwd: '/repo/sub',
  packageRoot: '/pkg',
  envFiles: () => ({}),
  crustHome: () => ({ kind: 'own' }),
  toplevel: () => '/repo',
  run: () => 7,
  applyEnv: () => {},
  chdir: () => {},
  say: () => {},
  warn: () => {},
  ...overrides,
})
const sample = (
  handler: Parameters<typeof defineCommand>[0]['handler'],
): TRunnableCommand =>
  defineCommand({
    name: 'sample',
    group: 'running work',
    summary: 'a newly registered capability',
    examples: [],
    env: [],
    repository: true,
    args: defineArgs({}),
    handler,
  })
for (const mode of ['own', 'other', 'invalid', 'refusal'] as const)
  test(
    [
      `given ${mode} dispatcher dependencies`,
      'when invoked',
      'it should resolve environment and home before dispatching',
    ].join(', '),
    async () => {
      // given
      let order: readonly string[] = []
      let warnings: readonly string[] = []
      let forwarded: unknown
      const command = sample((ports) => () => {
        order = [...order, 'handler']
        expect(ports.env).toEqual({ VALUE: 'shell', FILE: 'yes' })
        expect(ports.cwd).toBe('/repo')
        return Promise.resolve(3)
      })
      const deps = depsFor({
        commands: [command],
        env: { VALUE: 'shell' },
        envFiles: () => {
          order = [...order, 'env']
          return { VALUE: 'file', FILE: 'yes' }
        },
        crustHome: () => {
          order = [...order, 'home']
          return mode === 'other'
            ? { kind: 'other', cli: '/other/src/cli.ts' }
            : mode === 'invalid'
              ? { kind: 'invalid', home: '/bad' }
              : { kind: 'own' }
        },
        toplevel: () => {
          order = [...order, 'git']
          return mode === 'refusal' ? undefined : '/repo'
        },
        applyEnv: () => {
          order = [...order, 'apply']
        },
        chdir: (root) => {
          order = [...order, 'chdir']
          expect(root).toBe('/repo')
        },
        run: (run) => {
          order = [...order, 'run']
          forwarded = run
          return 3
        },
        warn: (line) => {
          warnings = [...warnings, line]
        },
      })
      // when
      const actual = await main(deps)(['sample'])
      // then
      expect(actual).toBe(mode === 'invalid' || mode === 'refusal' ? 2 : 3)
      expect(order).toEqual(
        mode === 'invalid'
          ? ['env', 'home']
          : mode === 'other'
            ? ['env', 'home', 'run']
            : mode === 'refusal'
              ? ['env', 'home', 'git']
              : ['env', 'home', 'git', 'apply', 'chdir', 'handler'],
      )
      if (mode === 'other')
        expect(forwarded).toMatchObject({
          script: '/other/src/cli.ts',
          args: ['sample'],
          cwd: '/repo/sub',
          env: { VALUE: 'shell', FILE: 'yes' },
        })
      if (mode === 'invalid')
        expect(warnings[0]).toContain('CRUST_HOME names /bad')
      if (mode === 'refusal')
        expect(warnings[0]).toContain('is not inside a Git repository')
    },
  )
test(
  [
    'given a newly appended definition',
    'when listed helped and run',
    'it should require only its registry entry',
  ].join(', '),
  async () => {
    // given
    const command = defineCommand({
      name: 'sample',
      group: 'running work',
      summary: 'a newly registered capability',
      examples: [],
      env: [],
      repository: false,
      args: defineArgs({
        label: {
          kind: 'value',
          flag: '--label',
          usage: '--label <value>',
          description: 'the selected label',
          schema: z.string().optional(),
        },
      }),
      handler: (ports) => (args) => {
        ports.say(args.label ?? '')
        return Promise.resolve(7)
      },
    })
    const commands = [...COMMANDS, command]
    let said: readonly string[] = []
    const deps = depsFor({
      commands,
      say: (line) => {
        said = [...said, line]
      },
    })
    silenceTerminal()
    try {
      // when
      const listed = await main(deps)([])
      const helped = await main(deps)(['help', 'sample'])
      const ran = await main(deps)(['sample', '--label', 'chosen'])
      // then
      expect(listed).toBe(0)
      expect(helped).toBe(0)
      expect(ran).toBe(7)
      expect(said).toEqual(['chosen'])
      expect(terminalOutput()).toContain('a newly registered capability')
      expect(terminalOutput()).toContain('--label <value>')
      expect(terminalOutput()).toContain('the selected label')
    } finally {
      restoreTerminal()
    }
  },
)
for (const mode of ['unknown', 'usage', 'throw'] as const)
  test(
    [
      `given dispatcher ${mode} failure`,
      'when called',
      'it should report the correct boundary diagnostic and status',
    ].join(', '),
    async () => {
      // given
      const command = sample(() => () => {
        throw new Error('handler failed')
      })
      let warnings: readonly string[] = []
      const deps = depsFor({
        commands: [command],
        warn: (line) => {
          warnings = [...warnings, line]
        },
      })
      // when
      const actual = await main(deps)(
        mode === 'unknown'
          ? ['unknown']
          : mode === 'usage'
            ? ['sample', '--unknown']
            : ['sample'],
      )
      // then
      expect(actual).toBe(mode === 'throw' ? 1 : 2)
      if (mode === 'usage')
        expect(warnings).toEqual([
          'crust sample: unknown flag: --unknown',
          renderUsage(command),
          'Run `crust help sample` for every argument.',
        ])
      else
        expect(warnings[0]).toContain(
          mode === 'unknown' ? 'unknown command "unknown"' : 'handler failed',
        )
    },
  )
test(
  [
    'given a discovery command outside Git',
    'when dispatched',
    'it should preserve the starting directory without changing directories',
  ].join(', '),
  async () => {
    // given
    const command = {
      ...sample((ports) => () => {
        expect(ports.cwd).toBe('/outside')
        expect(ports.repositoryRoot).toBeUndefined()
        return Promise.resolve(0)
      }),
      repository: false,
    }
    const deps = depsFor({
      cwd: '/outside',
      commands: [command],
      toplevel: () => undefined,
      chdir: () => {
        throw new Error('must not chdir')
      },
    })
    // when
    const actual = await main(deps)(['sample'])
    // then
    expect(actual).toBe(0)
  },
)

test(
  [
    'given the live process adapters',
    'when applying only an isolated environment key and writing output',
    'it should merge without replacing existing values and preserve output lines',
  ].join(', '),
  () => {
    // given
    const key = 'CRUST_TEST_DISPATCH_ENV'
    const previous = process.env[key]
    const cwd = process.cwd()
    silenceTerminal()
    try {
      // when
      liveCliDeps.applyEnv({ [key]: 'first' })
      liveCliDeps.applyEnv({ [key]: 'second' })
      liveCliDeps.chdir(cwd)
      liveCliDeps.say('stdout adapter')
      liveCliDeps.warn('stderr adapter')
      // then
      expect(process.env[key]).toBe(previous ?? 'first')
      expect(terminalOutput()).toContain('stdout adapter')
    } finally {
      if (previous === undefined) delete process.env[key]
      restoreTerminal()
    }
  },
)

test(
  [
    'given the unknown decision name deny',
    'when dispatched',
    'it should reject the command before touching a run',
  ].join(', '),
  async () => {
    // given
    let warned: readonly string[] = []
    // when
    const result = await main(
      depsFor({
        warn: (line) => {
          warned = [...warned, line]
        },
      }),
    )(['deny', 'fbf49583'])
    // then
    expect(result).toBe(2)
    expect(warned[0]).toContain('unknown command "deny"')
  },
)

for (const name of ['run', 'operator', 'triage'])
  test(
    [
      `given a recorded ${name} request`,
      'when the printed continuation is dispatched',
      'it should retain command prompt and run id',
    ].join(', '),
    async () => {
      // given
      let seen: unknown
      const command = defineCommand({
        name,
        group: 'running work',
        summary: 'fixture',
        examples: [],
        env: [],
        repository: true,
        args: defineArgs(runArgSpec),
        handler: () => (args) => {
          seen = args
          return Promise.resolve(7)
        },
      })
      // when
      const actual = await main(depsFor({ commands: [command] }))([
        name,
        ...resumeArgv(['fix the login bug'], 'a1b2c3d4'),
      ])
      // then
      expect(actual).toBe(7)
      expect(seen).toMatchObject({
        prompt: 'fix the login bug',
        runId: 'a1b2c3d4',
        resume: true,
      })
    },
  )
