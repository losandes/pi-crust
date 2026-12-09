import { safeParseSettlement } from '@polyn/pi-crust-core/typedefs'
import { parse } from 'smol-toml'

/** Compare the documented public environment with the stamped example. */
export const envExampleFaults = (
  seen: Readonly<{ example: string; reference: string }>,
): readonly string[] => {
  const lines = seen.example.split('\n')
  const variable = /^# ([A-Z][A-Z0-9_]*)=\S/
  const example = new Set(
    lines.flatMap((line) => variable.exec(line)?.[1] ?? []),
  )
  const section =
    seen.reference.split('### Variables you can set\n')[1]?.split(/^#/m)[0] ??
    ''
  const reference = new Set(
    section.split('\n').flatMap((line) => {
      const cell = /^\|([^|]*)\|/.exec(line)?.[1] ?? ''
      return [...cell.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].flatMap(
        (match) => match[1] ?? [],
      )
    }),
  )
  return [
    ...[...example]
      .filter((name) => !reference.has(name))
      .map((name) => `example variable not in reference: ${name}`),
    ...[...reference]
      .filter((name) => !example.has(name))
      .map((name) => `reference variable not in example: ${name}`),
    ...['CRUST_POLL_MS', 'CRUST_UI_HOST', 'CRUST_PATH_POLICY']
      .filter((name) => example.has(name))
      .map((name) => `internal variable in example: ${name}`),
    ...['CRUST_SKIP_MACHINE_CONFIG', 'CRUST_MACHINE_CONFIG', 'CRUST_DATA_DIR']
      .filter((name) => !example.has(name))
      .map((name) => `required variable missing from example: ${name}`),
    ...((seen.example.split(/^# [A-Z][A-Z0-9_]*=\S/m)[0] ?? '').includes(
      '.env.local',
    )
      ? []
      : ['example header must name .env.local']),
  ]
}

export const FRESH_INSTALL_FILES: readonly string[] = [
  '.env.pi-crust.example',
  'pi-crust.toml',
]
export type TFreshInstall = Readonly<{
  files: readonly string[]
  installed: string
  template: string
  example: string
  exampleTemplate: string
}>

/** Pure checks of the fresh-install file set and inactive task examples. */
export const installFaults = ({
  files,
  installed,
  template,
  example,
  exampleTemplate,
}: TFreshInstall): readonly string[] => {
  const parsed = safeParseSettlement(() => parse(installed))
  return [
    ...(JSON.stringify(files.toSorted()) === JSON.stringify(FRESH_INSTALL_FILES)
      ? []
      : [
          `fresh install files differ: expected ${FRESH_INSTALL_FILES.join(', ')}; found ${files.toSorted().join(', ')}`,
        ]),
    ...(example === exampleTemplate
      ? []
      : [
          '.env.pi-crust.example differs from templates/project/env.pi-crust.example',
        ]),
    ...(installed === template
      ? []
      : ['pi-crust.toml differs from templates/project/pi-crust.toml']),
    ...(parsed.status === 'error'
      ? [`pi-crust.toml is not valid TOML: ${parsed.error.message}`]
      : Object.keys(parsed.data).length === 0
        ? []
        : [
            'pi-crust.toml must parse to an empty document; tasks must be inactive',
          ]),
    ...(/^# \[tasks\.[A-Za-z][A-Za-z0-9_.:-]*\]$/m.test(installed)
      ? []
      : ['pi-crust.toml has no commented example task table']),
    ...(/^# when = \[\{ on = "(?:change|deliver)"/m.test(installed)
      ? []
      : ['pi-crust.toml has no commented change or deliver trigger']),
    ...(/^# when = .*skip = \[\s*"[^"\n]+"/m.test(installed) ||
    /^# skip = \[\s*"[^"\n]+"/m.test(installed)
      ? []
      : ['pi-crust.toml has no commented non-empty skip list']),
  ]
}
