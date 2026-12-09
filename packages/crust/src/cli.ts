#!/usr/bin/env bun
import { errorMessage, settleAsync } from '@polyn/pi-crust-core/typedefs'
import { COMMANDS } from './commands'
import type { TRunnableCommand } from './commands/_args/command'
import { flushExit } from './commands/_data/flush-exit'
import { resolveCrustHome } from './commands/_data/resolve-crust-home'
import { resolveEnvFiles } from './commands/_data/resolve-env-files'
import { runProgram } from './commands/_data/run-program'
import { resolveGitToplevel } from './domains/workspace'
import { CLI_ENTRY, PACKAGE_ROOT, type TEnv } from './lib/system'
export type TCliDeps = Readonly<{
  env: TEnv
  cwd: string
  packageRoot: string
  envFiles: typeof resolveEnvFiles
  crustHome: typeof resolveCrustHome
  toplevel: typeof resolveGitToplevel
  run: typeof runProgram
  commands: readonly TRunnableCommand[]
  applyEnv: (env: TEnv) => void
  chdir: (cwd: string) => void
  say: (line: string) => void
  warn: (line: string) => void
}>
export const main =
  (deps: TCliDeps) =>
  async (argv: readonly string[]): Promise<number> => {
    const env = { ...deps.envFiles(deps.cwd), ...deps.env }
    const home = deps.crustHome(env.CRUST_HOME, deps.cwd, deps.packageRoot)
    if (home.kind === 'invalid') {
      deps.warn(
        `crust: CRUST_HOME names ${home.home}, which holds no pi-crust CLI package: ${home.home}/${CLI_ENTRY} does not exist. CRUST_HOME names a CLI package directory, which is packages/crust in a checkout.`,
      )
      return 2
    }
    if (home.kind === 'other')
      return deps.run({ script: home.cli, args: argv, cwd: deps.cwd, env })
    const [name = 'default', ...rest] = argv
    const command = deps.commands.find((command) => command.name === name)
    if (command === undefined) {
      deps.warn(
        `crust: unknown command "${name}". Run \`crust help\` to list the commands.`,
      )
      return 2
    }
    const root = deps.toplevel(deps.cwd)
    if (command.repository && root === undefined) {
      deps.warn(
        `crust ${name}: ${deps.cwd} is not inside a Git repository. Run \`git init\` to create one, then \`crust init\` to set pi-crust up in it.`,
      )
      return 2
    }
    deps.applyEnv(env)
    if (root !== undefined) deps.chdir(root)
    const result = await settleAsync(() =>
      command.run({
        env,
        cwd: root ?? deps.cwd,
        repositoryRoot: root,
        say: deps.say,
        warn: deps.warn,
        commands: deps.commands,
      })(rest),
    )
    if (result.status === 'error') {
      deps.warn(errorMessage(result.error))
      return 1
    }
    return result.data
  }
export const liveCliDeps: TCliDeps = {
  env: process.env,
  cwd: process.cwd(),
  packageRoot: PACKAGE_ROOT,
  envFiles: resolveEnvFiles,
  crustHome: resolveCrustHome,
  toplevel: resolveGitToplevel,
  run: runProgram,
  commands: COMMANDS,
  applyEnv: (env) => {
    Object.entries(env).forEach(([key, value]) => {
      if (process.env[key] === undefined && value !== undefined)
        // biome-ignore lint/plugin/no-array-mutation: the process boundary owns applying environment-file values to Node's external environment API
        process.env[key] = value
    })
  },
  chdir: (cwd) => process.chdir(cwd),
  say: (line) => {
    process.stdout.write(`${line}\n`)
  },
  warn: (line) => {
    process.stderr.write(`${line}\n`)
  },
}
if (import.meta.main)
  await flushExit({
    stdout: process.stdout,
    stderr: process.stderr,
    exit: process.exit,
  })(await main(liveCliDeps)(process.argv.slice(2)))
