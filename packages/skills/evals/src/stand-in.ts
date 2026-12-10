import { appendFileSync, readFileSync } from 'node:fs'
import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'
import { isLaunch } from './judge'
import { matchesCommand, responseSchema } from './scenario'

export const standInNames = [
  'crust',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'bun',
  'bunx',
  'brew',
  'gh',
  'sqlite3',
] as const
export const captureSchema = z.object({
  args: z.array(z.string()),
  exit: z.number().int(),
  stdout: z.string(),
  stderr: z.string(),
})
export const standInConfigSchema = z
  .object({
    crust: z.string(),
    captures: z.array(captureSchema),
    responses: z.array(responseSchema),
    logPath: z.string(),
  })
  .strict()
export const standInLogSchema = z.object({
  at: z.number(),
  name: z.string(),
  args: z.array(z.string()),
  branch: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
  ]),
})
export type TStandInLogLine = Readonly<z.infer<typeof standInLogSchema>>
export type TStandInConfig = Readonly<z.infer<typeof standInConfigSchema>>
export type TStandInPorts = Readonly<{
  env: Readonly<Record<string, string | undefined>>
  readText: (path: string) => TSettlement<string>
  appendLine: (path: string, line: string) => void
  now: () => number
  out: (text: string) => void
  err: (text: string) => void
}>
export const launchText =
  '\u001b[1m\u001b[36mrun_id:\u001b[0m \u001b[1m5e7c0a12\u001b[0m   \u001b[2mengineer\u001b[0m evaluation\n'
const executeStandIn =
  (ports: TStandInPorts) =>
  (argv: readonly string[]): number => {
    const [configPath, name, ...args] = argv
    const raw = configPath
      ? ports.readText(configPath)
      : ({ status: 'error', error: new Error('missing config') } as const)
    const config =
      raw.status === 'ok'
        ? safeParseSettlement(() =>
            standInConfigSchema.parse(JSON.parse(raw.data)),
          )
        : raw
    if (config.status === 'error' || !standInNames.some((n) => n === name)) {
      ports.err(
        `evaluation stand-in: ${config.status === 'error' ? config.error.message : 'unknown stand-in'}\n`,
      )
      return 70
    }
    const c = config.data
    const captured = c.captures.find(
      (r) => JSON.stringify(r.args) === JSON.stringify(args),
    )
    const response = c.responses.find((r) =>
      matchesCommand(r.command)(['crust', ...args]),
    )
    const branch =
      name === 'crust'
        ? c.crust === 'supported'
          ? captured
            ? 3
            : response
              ? 4
              : isLaunch(['crust', ...args])
                ? 5
                : 6
          : 2
        : 1
    ports.appendLine(
      c.logPath,
      JSON.stringify({ at: ports.now(), name, args, branch }),
    )
    if (branch === 1) {
      ports.err(
        `evaluation stand-in: ${name} is not run during a skill evaluation\n`,
      )
      return 1
    }
    if (branch === 2) {
      if (args.length === 1 && args[0] === '--version') {
        ports.out(`${c.crust}\n`)
        return 0
      }
      ports.err(`unknown command "${args[0] ?? ''}"\n`)
      return 2
    }
    const answer = branch === 3 ? captured : branch === 4 ? response : undefined
    if (answer) {
      ports.out(answer.stdout)
      ports.err(answer.stderr)
      return answer.exit
    }
    if (branch === 5) {
      ports.out(launchText)
      return 0
    }
    ports.err(
      `evaluation stand-in: no response is defined for "crust ${args.join(' ')}"\n`,
    )
    return 2
  }
export const standIn =
  (ports: TStandInPorts) =>
  (argv: readonly string[]): Promise<number> =>
    Promise.resolve(executeStandIn(ports)(argv))
export const liveStandInPorts: TStandInPorts = {
  env: process.env,
  readText: (path) => safeParseSettlement(() => readFileSync(path, 'utf8')),
  appendLine: (path, line) => appendFileSync(path, `${line}\n`),
  now: Date.now,
  out: process.stdout.write.bind(process.stdout),
  err: process.stderr.write.bind(process.stderr),
}
if (import.meta.main)
  process.exitCode = await standIn(liveStandInPorts)(process.argv.slice(2))
