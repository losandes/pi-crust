#!/usr/bin/env bun
// Archive, manifest, compatibility, README and host-listing decisions live in package-faults.ts.
// This boundary spawns tar, git, npm and Pi; the test runner has no Pi binary.
import { spawnSync } from 'node:child_process'
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { safeParseSettlement, settledOr } from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import {
  archiveFaults,
  compatibilityFaults,
  installFaults,
  licenseFaults,
  listingFaults,
  manifestFaults,
  parseArgs,
  parseListing,
  readCrustVersion,
  readmeFaults,
  type TCheckArgs,
} from './package-faults'

const root = resolve(import.meta.dir, '../..')
const report = (message: string) =>
  process.stderr.write(`check-skills-package: ${message}\n`)
const text = (path: string): string =>
  settledOr(
    safeParseSettlement(() => readFileSync(path, 'utf8')),
    '',
  )
const json = (path: string): unknown =>
  settledOr(
    safeParseSettlement((): unknown => JSON.parse(text(path))),
    undefined,
  )

const check = (args: TCheckArgs, scratch: string): number => {
  const home = join(scratch, 'home')
  const cwd = join(scratch, 'cwd')
  const unpacked = join(scratch, 'unpacked')
  ;[home, cwd, unpacked].forEach((path) => {
    mkdirSync(path, { recursive: true })
  })
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^(PI_|CRUST_)/.test(key)),
    ),
    HOME: home,
  }
  const piEnv = { ...env, PI_CODING_AGENT_DIR: join(home, '.pi/agent') }
  const run = (
    command: string,
    argv: readonly string[],
    options: Readonly<{
      env?: NodeJS.ProcessEnv
      cwd?: string
      input?: string
    }> = {},
  ) => {
    const result = spawnSync(command, [...argv], {
      env,
      cwd: root,
      encoding: 'utf8',
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
      ...options,
    })
    return {
      exitCode: result.status ?? 1,
      stdout: result.stdout ?? '',
      stderr: `${result.stderr ?? ''}${result.error?.message ?? ''}`,
      timedOut: z
        .object({ code: z.literal('ETIMEDOUT') })
        .safeParse(result.error).success,
    }
  }
  const archive = resolve(args.archive)
  const listed = run('tar', ['-tzf', archive])
  if (listed.exitCode !== 0) {
    report(listed.stderr)
    return 1
  }
  const paths = listed.stdout
    .split('\n')
    .filter((path) => path && !path.endsWith('/'))
    .map((path) => path.replace(/^package\//, ''))
  const extracted = run('tar', ['-xzf', archive, '-C', unpacked])
  if (extracted.exitCode !== 0) {
    report(extracted.stderr)
    return 1
  }
  const packageDir = join(unpacked, 'package')
  const trackedResult = run('git', ['ls-files', '-z', '--', 'packages/skills'])
  if (trackedResult.exitCode !== 0) {
    report(trackedResult.stderr)
    return 1
  }
  const tracked = trackedResult.stdout
    .split('\0')
    .filter(Boolean)
    .map((path) => path.replace(/^packages\/skills\//, ''))
  const manifest = json(join(packageDir, 'package.json'))
  const readme = text(join(packageDir, 'README.md'))
  const skill = text(join(packageDir, 'skills/pi-crust/SKILL.md'))
  const repositoryVersion = z
    .object({ version: z.string() })
    .parse(json(join(root, 'packages/crust/package.json'))).version
  const installed = args.crust
    ? (() => {
        const prefix = join(scratch, 'prefix')
        const installEnv = {
          ...env,
          PATH: `${resolve(args.crust.nodeBin)}:${prefix}/bin:/usr/bin:/bin`,
          npm_config_prefix: prefix,
          npm_config_cache: join(home, '.npm'),
        }
        const result = run(
          'npm',
          ['install', '-g', resolve(args.crust.archive)],
          { env: installEnv, cwd },
        )
        const versionResult = run('crust', ['--version'], {
          env: installEnv,
          cwd,
        })
        const version = readCrustVersion({
          exitCode: versionResult.exitCode,
          output: versionResult.stdout + versionResult.stderr,
        })
        return {
          faults: [
            ...installFaults({
              what: 'npm install of the crust archive',
              exitCode: result.exitCode,
              output: result.stdout + result.stderr,
            }),
            ...(version.status === 'error' ? [version.error.message] : []),
          ],
          versions:
            version.status === 'ok'
              ? [{ source: 'installed crust', version: version.data }]
              : [],
        }
      })()
    : { faults: [], versions: [] }
  const pi = resolve(args.pi)
  const piVersion = run(pi, ['--version'], { env: piEnv, cwd })
  process.stdout.write(piVersion.stdout + piVersion.stderr)
  const installation = run(pi, ['install', packageDir], {
    env: { ...piEnv, PI_OFFLINE: '1' },
    cwd,
  })
  const listing = run(
    pi,
    [
      '--mode',
      'rpc',
      '--no-session',
      '--offline',
      '--no-approve',
      '--no-mcp',
      '--no-context-files',
    ],
    { env: piEnv, cwd, input: '{"id":"1","type":"get_commands"}\n' },
  )
  const commands = parseListing(listing.stdout).map((command) => ({
    ...command,
    sourceInfo: {
      ...command.sourceInfo,
      path: existsSync(command.sourceInfo.path)
        ? realpathSync(command.sourceInfo.path)
        : command.sourceInfo.path,
    },
  }))
  const faults = [
    ...archiveFaults({ paths, tracked }),
    ...manifestFaults({ manifest, paths }),
    ...compatibilityFaults({
      manifest,
      skill,
      readme,
      versions: [
        { source: 'packages/crust/package.json', version: repositoryVersion },
        ...installed.versions,
      ],
    }),
    ...readmeFaults({ readme, paths }),
    ...licenseFaults({
      archive: text(join(packageDir, 'LICENSE')),
      repository: text(join(root, 'LICENSE')),
    }),
    ...installed.faults,
    ...installFaults({
      what: 'pi install',
      exitCode: installation.exitCode,
      output: installation.stdout + installation.stderr,
    }),
    ...listingFaults({ ...listing, commands, packageDir }),
  ]
  faults.forEach(report)
  if (faults.length === 0)
    process.stdout.write(
      `Checked ${paths.length} skills archive files; Pi loaded pi-crust and /crust.\n`,
    )
  return faults.length === 0 ? 0 : 1
}
const main = (): number => {
  const args = parseArgs(process.argv.slice(2))
  if (args.status === 'error') {
    report(args.error.message)
    return 2
  }
  const readable = safeParseSettlement(() => {
    accessSync(args.data.archive, constants.R_OK)
    accessSync(args.data.pi, constants.R_OK | constants.X_OK)
  })
  if (readable.status === 'error') {
    report(readable.error.message)
    return 2
  }
  const scratch = realpathSync(
    mkdtempSync(join(tmpdir(), 'crust-skills-package-')),
  )
  const result = safeParseSettlement(() => check(args.data, scratch))
  rmSync(scratch, { recursive: true, force: true })
  if (result.status === 'error') {
    report(result.error.message)
    return 1
  }
  return result.data
}
process.exitCode = main()
