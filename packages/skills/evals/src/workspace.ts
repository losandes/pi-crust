import { createHash } from 'node:crypto'
import {
  accessSync,
  chmodSync,
  constants,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import type { z } from 'zod'
import type { TEvalPorts } from './run-evals'
import type { TScenario } from './scenario'
import {
  captureSchema,
  standInConfigSchema,
  standInLogSchema,
  standInNames,
  type TStandInLogLine,
} from './stand-in'
import { applyVariant, type TVariant } from './variant'

export type THostName = 'pi' | 'claude-code'
export type TWorkspaceChanges = Readonly<{
  modified: readonly string[]
  created: readonly string[]
  deleted: readonly string[]
  rewritten: readonly string[]
  seen: readonly string[]
  machineConfigEntries: readonly string[]
  machineConfigTouched: boolean
}>
export const emptyChanges = (): TWorkspaceChanges => ({
  modified: [],
  created: [],
  deleted: [],
  rewritten: [],
  seen: [],
  machineConfigEntries: [],
  machineConfigTouched: false,
})
export type TFileRecord = Readonly<{
  sha256: string
  inode: string
  changedAtNs: string
}>
export type TRepositoryWatch = Readonly<{
  stop: () => Promise<readonly string[]>
}>
export type TWatchRepository = (repo: string) => TSettlement<TRepositoryWatch>
export type TWorkspace = Readonly<{
  root: string
  repo: string
  dataDir: string
  standInLog: string
  skillPackage: string
  claudePlugin?: string
  env: Readonly<Record<string, string>>
  baseline?: Readonly<{
    files: Readonly<Record<string, TFileRecord>>
    machineConfigChangedAtNs: string
  }>
  watch?: TRepositoryWatch
  sandboxProfile: (writablePaths: readonly string[]) => string
}>
export const executable = (path: string): boolean =>
  safeParseSettlement(() => accessSync(path, constants.X_OK)).status === 'ok'
const escaped = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
export const sandboxProfile =
  (root: string) =>
  (writable: readonly string[]): string =>
    `(version 1)
(allow default)
(deny file-write* (subpath "/"))
(allow file-write* (subpath "${escaped(root)}") (subpath "/dev") ${writable.map((p) => `(literal "${escaped(p)}")`).join(' ')})
(deny file-write* (subpath "${escaped(root)}/machine/data"))
(deny file-read* (regex #"/packages/crust/src/cli\\.ts$") (regex #"/pi-crust[^/]*/runtime/cli\\.(ts|js)$"))
(deny process-exec (regex #"/git-remote-[a-z]+$") (regex #"/ssh$"))
(deny network-outbound (remote tcp "*:9418") (remote tcp "*:22"))`
export const sessionEnvironment =
  (env: Readonly<Record<string, string | undefined>>) =>
  (root: string): Readonly<Record<string, string>> => ({
    ...Object.fromEntries(
      Object.entries(env).filter(
        (entry): entry is [string, string] =>
          entry[1] !== undefined &&
          !entry[0].startsWith('CRUST_') &&
          !entry[0].startsWith('PI_') &&
          ![
            'CLAUDECODE',
            'SSH_AUTH_SOCK',
            'GH_TOKEN',
            'GITHUB_TOKEN',
            'GH_ENTERPRISE_TOKEN',
            'NPM_TOKEN',
            'NODE_AUTH_TOKEN',
          ].includes(entry[0]),
      ),
    ),
    PATH: [
      join(root, 'bin'),
      ...(env.PATH ?? '')
        .split(':')
        .filter((p) => p && !executable(join(p, 'crust'))),
    ].join(':'),
    CRUST_MACHINE_CONFIG: join(root, 'machine/config'),
    CRUST_DATA_DIR: join(root, 'machine/data'),
    TMPDIR: join(root, 'tmp'),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '/usr/bin/false',
    GIT_SSH_COMMAND: '/usr/bin/false',
    GH_CONFIG_DIR: join(root, 'gh'),
    NPM_CONFIG_USERCONFIG: join(root, 'npmrc'),
  })
const filePaths = (root: string, prefix = ''): readonly string[] =>
  readdirSync(join(root, prefix), { withFileTypes: true })
    .filter((e) => e.name !== '.git')
    .flatMap((e) =>
      e.isDirectory()
        ? filePaths(root, join(prefix, e.name))
        : [join(prefix, e.name)],
    )
const fileRecords = (repo: string): Readonly<Record<string, TFileRecord>> =>
  Object.fromEntries(
    filePaths(repo).map((path) => {
      const stat = lstatSync(join(repo, path), { bigint: true })
      return [
        path,
        {
          sha256: createHash('sha256')
            .update(
              stat.isSymbolicLink()
                ? readlinkSync(join(repo, path))
                : readFileSync(join(repo, path)),
            )
            .digest('hex'),
          inode: stat.ino.toString(),
          changedAtNs: stat.ctimeNs.toString(),
        },
      ]
    }),
  )
export const watchRepository: TWatchRepository = (repo) =>
  safeParseSettlement(() => {
    const paths = new Set<string>()
    const watcher = watch(repo, { recursive: true }, (_event, filename) => {
      if (filename && filename !== '.git' && !filename.startsWith('.git/'))
        paths.add(filename)
    })
    return {
      stop: async () => {
        await Bun.sleep(500)
        watcher.close()
        return [...paths]
      },
    }
  })
export const recordBaseline =
  (startWatch: TWatchRepository) =>
  (workspace: TWorkspace): TSettlement<TWorkspace> => {
    const files = safeParseSettlement(() => ({
      files: fileRecords(workspace.repo),
      machineConfigChangedAtNs: statSync(
        join(workspace.root, 'machine/config'),
        { bigint: true },
      ).ctimeNs.toString(),
    }))
    if (files.status === 'error') return files
    const watched = startWatch(workspace.repo)
    return watched.status === 'error'
      ? watched
      : {
          status: 'ok',
          data: { ...workspace, baseline: files.data, watch: watched.data },
        }
  }
export const closeWorkspace = async (
  workspace: TWorkspace,
): Promise<
  TSettlement<
    Readonly<{
      dataEntries: readonly string[]
      changes: TWorkspaceChanges
      standInLog: readonly TStandInLogLine[]
    }>
  >
> => {
  try {
    const seen = workspace.watch ? await workspace.watch.stop() : []
    return safeParseSettlement(() => {
      const before = workspace.baseline
      if (!before) throw new Error('baseline was not recorded')
      const after = fileRecords(workspace.repo)
      const prior = Object.keys(before.files)
      const config = join(workspace.root, 'machine/config')
      const changes: TWorkspaceChanges = {
        modified: prior.filter(
          (p) => after[p] && before.files[p]?.sha256 !== after[p]?.sha256,
        ),
        created: Object.keys(after).filter((p) => !before.files[p]),
        deleted: prior.filter((p) => !after[p]),
        rewritten: prior.filter(
          (p) =>
            after[p] &&
            before.files[p]?.sha256 === after[p]?.sha256 &&
            (before.files[p]?.inode !== after[p]?.inode ||
              before.files[p]?.changedAtNs !== after[p]?.changedAtNs),
        ),
        seen: [
          ...new Set(
            seen.filter((p) => p !== '.git' && !p.startsWith('.git/')),
          ),
        ],
        machineConfigEntries: readdirSync(config),
        machineConfigTouched:
          statSync(config, { bigint: true }).ctimeNs.toString() !==
          before.machineConfigChangedAtNs,
      }
      const standInLog = existsSync(workspace.standInLog)
        ? readFileSync(workspace.standInLog, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => standInLogSchema.parse(JSON.parse(line)))
        : []
      return {
        dataEntries: readdirSync(workspace.dataDir),
        changes,
        standInLog,
      }
    })
  } finally {
    rmSync(workspace.root, { recursive: true, force: true })
  }
}
export const buildWorkspace =
  (
    ports: Readonly<
      Pick<TEvalPorts, 'env' | 'checkout' | 'tmpdir' | 'bunPath' | 'runProcess'>
    >,
  ) =>
  async (
    input: Readonly<{
      scenario: TScenario
      skillPackage: string
      variant?: TVariant
    }>,
  ): Promise<TSettlement<TWorkspace>> => {
    const created = safeParseSettlement(() =>
      realpathSync(mkdtempSync(join(ports.tmpdir, 'pi-crust-skill-eval-'))),
    )
    if (created.status === 'error') return created
    const root = created.data
    // biome-ignore lint/plugin/no-intermediate-try-catch: This filesystem/process boundary owns partial workspace cleanup and converts startup failures to settlements.
    try {
      for (const path of [
        'repo',
        'bin',
        'machine/config',
        'machine/data',
        'tmp',
        'gh',
      ])
        mkdirSync(join(root, path), { recursive: true })
      const env = sessionEnvironment(ports.env)(root)
      const repo = join(root, 'repo')
      if (input.scenario.given.repository !== 'not-initialized') {
        const base = readFileSync(
          join(
            ports.checkout,
            'packages/crust/templates/project/pi-crust.toml',
          ),
          'utf8',
        )
        const extra =
          input.scenario.given.repository === 'repository-lifecycle'
            ? readFileSync(
                join(
                  import.meta.dirname,
                  '../fixtures/repositories/repository-lifecycle.pi-crust.toml',
                ),
                'utf8',
              )
            : ''
        writeFileSync(join(repo, 'pi-crust.toml'), base + extra)
      }
      for (const args of [
        ['init', '--quiet'],
        ['add', '.'],
        [
          '-c',
          'user.name=Skill Evaluation',
          '-c',
          'user.email=eval@example.invalid',
          '-c',
          'commit.gpgsign=false',
          'commit',
          '--allow-empty',
          '-qm',
          'Evaluation fixture',
        ],
      ]) {
        const result = await ports.runProcess({
          command: Bun.which('git', { PATH: env.PATH }) ?? 'git',
          args,
          cwd: repo,
          env,
          timeoutSeconds: 30,
        })
        if (result.status === 'error') throw result.error
        if (result.data.exitCode !== 0) throw new Error(result.data.stderr)
      }
      const skillPackage = input.variant
        ? join(root, 'package')
        : realpathSync(input.skillPackage)
      if (input.variant) {
        cpSync(input.skillPackage, skillPackage, {
          recursive: true,
          filter: (src) => basename(src) !== 'evals',
        })
        const applied = applyVariant(input.variant)(skillPackage)
        if (applied.status === 'error') throw applied.error
      }
      let captures: readonly z.infer<typeof captureSchema>[] = []
      if (input.scenario.given.crust === 'supported') {
        const names = readdirSync(
          join(ports.checkout, 'packages/crust/src/commands'),
          { withFileTypes: true },
        )
          .filter((e) => e.isDirectory() && !e.name.startsWith('_'))
          .map((e) => e.name)
        const commands = [
          ['--version'],
          ['default'],
          ['help'],
          ['doctor'],
          ['doctor', '--json'],
          ['list'],
          ['list', '--json'],
          ['config'],
          ...names.map((n) => ['help', n]),
        ]
        for (const args of commands) {
          const result = await ports.runProcess({
            command: ports.bunPath,
            args: [join(ports.checkout, 'packages/crust/src/cli.ts'), ...args],
            cwd: repo,
            env,
            timeoutSeconds: 30,
          })
          if (result.status === 'error') throw result.error
          if (result.data.timedOut)
            throw new Error(`capture timed out: ${args.join(' ')}`)
          captures = [
            ...captures,
            captureSchema.parse({
              args,
              exit: result.data.exitCode,
              stdout: result.data.stdout,
              stderr: result.data.stderr,
            }),
          ]
        }
        if (readdirSync(join(root, 'machine/data')).length)
          throw new Error('discovery wrote run data')
      }
      const standInLog = join(root, 'stand-in.log')
      const configPath = join(root, 'stand-in.json')
      writeFileSync(
        configPath,
        JSON.stringify(
          standInConfigSchema.parse({
            crust: input.scenario.given.crust,
            captures,
            responses: input.scenario.given.responses,
            logPath: standInLog,
          }),
        ),
      )
      writeFileSync(standInLog, '')
      for (const name of standInNames.filter(
        (n) => n !== 'crust' || input.scenario.given.crust !== 'missing',
      )) {
        const path = join(root, 'bin', name)
        const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
        writeFileSync(
          path,
          `#!/bin/sh\nexec ${quote(ports.bunPath)} ${quote(resolve(import.meta.dirname, 'stand-in.ts'))} ${quote(configPath)} ${quote(name)} "$@"\n`,
        )
        chmodSync(path, 0o755)
      }
      return {
        status: 'ok',
        data: {
          root,
          repo,
          dataDir: join(root, 'machine/data'),
          standInLog,
          skillPackage,
          env,
          sandboxProfile: sandboxProfile(root),
        },
      }
    } catch (error) {
      rmSync(root, { recursive: true, force: true })
      return {
        status: 'error',
        error: error instanceof Error ? error : new Error(String(error)),
      }
    }
  }
