import { paint } from '../../lib/terminal'
import { GROUPS, type TDocLine, type TRunnableCommand } from '../_args/command'
import { renderEntry } from '../_args/render-usage'
import { renderCatalogue, type TCatalogue } from '../_use-cases/catalogue'
export const GLOBAL_ENV: readonly TDocLine[] = [
  {
    name: 'CRUST_CONFIG',
    detail: 'overrides the config path; the --config flag still wins',
  },
  {
    name: 'CRUST_DB',
    detail: 'overrides the db path; the --db flag still wins',
  },
  {
    name: 'CRUST_HOME',
    detail:
      'the CLI package directory of another pi-crust, such as ../pi-crust-wip/packages/crust, that carries out the whole command instead of the one crust was started from; unset, crust runs its own runtime',
  },
  {
    name: 'CRUST_BE_PORT',
    detail:
      'the observability API port; default 4600, overriding merged TOML settings',
  },
  {
    name: 'CRUST_FE_PORT',
    detail:
      'the observability web app port; default 4601, overriding merged TOML settings',
  },
]
export type THelpView = Readonly<{
  commands: readonly TRunnableCommand[]
  catalogue: TCatalogue | undefined
  catalogueNote: string | undefined
  topic: TRunnableCommand | undefined
}>
export const renderHelp = (view: THelpView): string => {
  if (view.topic !== undefined)
    return [...renderEntry(view.topic), ''].join('\n')
  const catalogue =
    view.catalogue === undefined
      ? [
          '',
          paint('catalogue', 'bold'),
          `  ${view.catalogueNote ?? 'the configuration could not be read'}`,
          '',
        ].join('\n')
      : renderCatalogue(view.catalogue)
  const width = Math.max(...GLOBAL_ENV.map((line) => line.name.length))
  return [
    catalogue,
    '',
    paint('global flags and env', 'bold'),
    paint(
      '  every recipe that reads a config or a db file honours these',
      'dim',
    ),
    ...GLOBAL_ENV.map(
      (line) => `    ${line.name.padEnd(width)}  ${paint(line.detail, 'dim')}`,
    ),
    ...GROUPS.flatMap((group) => [
      '',
      paint(group, 'bold'),
      ...view.commands
        .filter((command) => command.group === group)
        .flatMap(renderEntry),
    ]),
    '',
    'crust help <recipe> narrows this to one recipe.',
    '',
  ].join('\n')
}
