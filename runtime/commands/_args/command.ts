import { EXIT } from '../../lib/contracts'
import type { TEnv } from '../../lib/system'
import type { TArgSpecs, TArgs, TDefinedArgs } from './arg-specs'
import { parseArgs } from './parse-args'
import { renderUsage } from './render-usage'
export const GROUPS = [
  'getting started',
  'running work',
  'steering a run',
  'reading the trace',
  'housekeeping',
] as const
export type TGroup = (typeof GROUPS)[number]
export type TDocLine = Readonly<{ name: string; detail: string }>
export type TUsageError = Readonly<{
  kind: 'usage'
  messages: readonly string[]
}>
export type TCommandMeta = Readonly<{
  name: string
  group: TGroup
  summary: string
  usage?: string
  examples: readonly string[]
  env: readonly TDocLine[]
  repository: boolean
  lifecycle?: string
}>
export type TCommandPorts = Readonly<{
  env: TEnv
  cwd: string
  repositoryRoot: string | undefined
  say: (line: string) => void
  warn: (line: string) => void
  commands: readonly TRunnableCommand[]
}>
export type TCommand<T extends TArgSpecs> = TCommandMeta &
  Readonly<{
    args: TDefinedArgs<T>
    handler: (ports: TCommandPorts) => (args: TArgs<T>) => Promise<number>
  }>
export type TRunnableCommand = TCommandMeta &
  Readonly<{
    args: Readonly<{ spec: TArgSpecs }>
    run: (ports: TCommandPorts) => (argv: readonly string[]) => Promise<number>
  }>
export const reportUsage =
  (
    ports: Readonly<Pick<TCommandPorts, 'warn'>>,
    command: TCommandMeta & Readonly<{ args: Readonly<{ spec: TArgSpecs }> }>,
  ) =>
  (messages: readonly string[]): number => {
    messages.forEach((message) => {
      ports.warn(`crust ${command.name}: ${message}`)
    })
    ports.warn(renderUsage(command))
    ports.warn(`Run \`crust help ${command.name}\` for every argument.`)
    return EXIT.USAGE
  }
export const defineCommand = <T extends TArgSpecs>(
  command: TCommand<T>,
): TRunnableCommand => ({
  ...command,
  run: (ports) => (argv) => {
    const parsed = parseArgs(command.args)(argv)
    return parsed.status === 'error'
      ? Promise.resolve(reportUsage(ports, command)(parsed.error.messages))
      : command.handler(ports)(parsed.data)
  },
})
