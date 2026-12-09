import { paint } from '../../lib/terminal'
import type { TArgSpecs } from './arg-specs'
import type { TCommandMeta, TDocLine } from './command'

type TDocumentation = TCommandMeta &
  Readonly<{ args: Readonly<{ spec: TArgSpecs }> }>
export const renderUsage = (command: TDocumentation): string => {
  if (command.usage !== undefined)
    return `usage: crust ${command.name} ${command.usage}`
  const entries = Object.values(command.args.spec)
  const ordered = [
    ...entries.filter((arg) => arg.kind === 'positional'),
    ...entries.filter((arg) => arg.kind !== 'positional' && !arg.hidden),
  ]
  return [
    `usage: crust ${command.name}`,
    ...ordered.map((arg) =>
      arg.schema.safeParse(undefined).success ? `[${arg.usage}]` : arg.usage,
    ),
  ].join(' ')
}
const renderLines = (lines: readonly TDocLine[]): readonly string[] => {
  const width = Math.max(4, ...lines.map((line) => line.name.length))
  return lines.map(
    (line) => `    ${line.name.padEnd(width)}  ${paint(line.detail, 'dim')}`,
  )
}
export const renderEntry = (command: TDocumentation): readonly string[] => {
  const args = Object.values(command.args.spec)
  const positionals = args
    .filter((a) => a.kind === 'positional')
    .map((a) => ({ name: a.usage, detail: a.description }))
  const flags = args.flatMap((a) =>
    a.kind !== 'positional' && !a.hidden
      ? [
          {
            name: a.usage + (a.short === undefined ? '' : ` (${a.short})`),
            detail: a.description,
          },
        ]
      : [],
  )
  return [
    '',
    paint(command.name, 'bold'),
    `  ${command.summary}`,
    `  ${renderUsage(command).replace('usage: ', '')}`,
    ...(positionals.length
      ? ['  arguments:', ...renderLines(positionals)]
      : []),
    ...(flags.length ? ['  flags:', ...renderLines(flags)] : []),
    ...(command.env.length ? ['  env:', ...renderLines(command.env)] : []),
    ...(command.examples.length
      ? ['  examples:', ...command.examples.map((e) => `    ${e}`)]
      : []),
  ]
}
