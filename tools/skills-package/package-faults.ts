import {
  safeParseSettlement,
  type TSettlement,
} from '@polyn/pi-crust-core/typedefs'
import { z } from 'zod'

export type TCheckArgs = Readonly<{
  archive: string
  pi: string
  crust: Readonly<{ archive: string; nodeBin: string }> | undefined
}>
export type TCliVersion = Readonly<{ source: string; version: string }>
export type TListedCommand = Readonly<{
  name: string
  source: string
  sourceInfo: Readonly<{ path: string; source: string }>
}>

const usage =
  'usage: bun tools/skills-package/check-package.ts --archive <path.tgz> --pi <pi executable> [--crust-archive <path.tgz> --node-bin <directory holding node and npm>]'
const flags = ['--archive', '--pi', '--crust-archive', '--node-bin']
export const parseArgs = (argv: readonly string[]): TSettlement<TCheckArgs> => {
  const pairs = argv
    .filter((_, index) => index % 2 === 0)
    .map((flag, index) => ({ flag, value: argv[index * 2 + 1] }))
  const flagValue = (flag: string) =>
    pairs.find((pair) => pair.flag === flag)?.value
  const archive = flagValue('--archive')
  const pi = flagValue('--pi')
  const crustArchive = flagValue('--crust-archive')
  const nodeBin = flagValue('--node-bin')
  if (
    pairs.some(
      ({ flag, value }) =>
        !(flags.includes(flag) && value) || value.startsWith('--'),
    ) ||
    new Set(pairs.map(({ flag }) => flag)).size !== pairs.length ||
    !archive ||
    !pi ||
    Boolean(crustArchive) !== Boolean(nodeBin)
  )
    return { status: 'error', error: new Error(usage) }
  return {
    status: 'ok',
    data: {
      archive,
      pi,
      crust:
        crustArchive && nodeBin
          ? { archive: crustArchive, nodeBin }
          : undefined,
    },
  }
}

const roots = ['package.json', 'README.md', 'LICENSE']
const ships = (path: string): boolean =>
  !(path.split('/').includes('..') || path.includes('\\')) &&
  (roots.includes(path) ||
    path === 'skills/pi-crust/SKILL.md' ||
    /^skills\/pi-crust\/(cookbooks|references)\/[^/]+\.md$/.test(path) ||
    path === 'adapters/pi/extensions/crust/index.ts' ||
    (/^adapters\/pi\/extensions\/crust\/src\/[^/]+\.ts$/.test(path) &&
      !path.endsWith('.test.ts')))
export const archiveFaults = ({
  paths,
  tracked,
}: Readonly<{
  paths: readonly string[]
  tracked: readonly string[]
}>): readonly string[] => [
  ...[...new Set(paths)]
    .filter(
      (path) =>
        !(ships(path) && (roots.includes(path) || tracked.includes(path))),
    )
    .map((path) => `unexpected archive path: ${path}`),
  ...[...new Set([...tracked.filter(ships), ...roots])]
    .filter((path) => !paths.includes(path))
    .map((path) => `missing archive path: ${path}`),
]

const objectSchema = z.record(z.string(), z.unknown())
const compatibilitySchema = z.object({
  cli: z.string().min(1),
  discoverySchema: z.number().int(),
})
const compatibility = (manifest: unknown) => {
  const object = objectSchema.safeParse(manifest)
  return compatibilitySchema.safeParse(
    object.success ? object.data.crustCompatibility : undefined,
  )
}
const resourceExists =
  (paths: readonly string[]) =>
  (entry: string): boolean => {
    const path = entry.replace(/^\.\//, '').replace(/\/$/, '')
    return (
      Boolean(path) &&
      !/^[/+!-]/.test(path) &&
      !path.split('/').includes('..') &&
      !/[*?[\]{}]/.test(path) &&
      paths.some((item) => item === path || item.startsWith(`${path}/`))
    )
  }
export const manifestFaults = ({
  manifest,
  paths,
}: Readonly<{
  manifest: unknown
  paths: readonly string[]
}>): readonly string[] => {
  const parsed = objectSchema.safeParse(manifest)
  if (!parsed.success) return ['manifest is not a JSON object']
  const value = parsed.data
  const access = objectSchema.safeParse(value.publishConfig)
  const pi = objectSchema.safeParse(value.pi)
  return [
    ...(value.name === '@polyn/pi-crust-skills'
      ? []
      : [
          `manifest name is "${typeof value.name === 'string' ? value.name : ''}", not "@polyn/pi-crust-skills"`,
        ]),
    ...('private' in value ? ['manifest is marked private'] : []),
    ...(access.success && access.data.access === 'public'
      ? []
      : ['manifest publishConfig.access is not "public"']),
    ...('scripts' in value ? ['manifest declares scripts'] : []),
    ...(['dependencies', 'peerDependencies', 'optionalDependencies'].some(
      (key) => {
        const dependencies = objectSchema.safeParse(value[key])
        return dependencies.success && '@polyn/pi-crust' in dependencies.data
      },
    )
      ? ['manifest depends on @polyn/pi-crust']
      : []),
    ...['skills', 'extensions'].flatMap((key) => {
      const entries = z
        .array(z.string())
        .min(1)
        .safeParse(pi.success ? pi.data[key] : undefined)
      return entries.success
        ? entries.data
            .filter((entry) => !resourceExists(paths)(entry))
            .map(
              (entry) =>
                `manifest pi.${key} entry "${entry}" names no archive path`,
            )
        : [`manifest declares no pi.${key}`]
    }),
    ...(compatibility(manifest).success
      ? []
      : ['manifest declares no crustCompatibility']),
  ]
}

const rangePattern = /^>=(\d+)\.(\d+)\.(\d+) <(\d+)\.(\d+)\.(\d+)$/
const versionPattern = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/
const rangeMessage = (range: string) =>
  `supported crust range "${range}" is not of the form ">=A.B.C <D.E.F"`
const compareTriples = (
  left: readonly number[],
  right: readonly number[],
): number =>
  left
    .map((part, index) => part - (right[index] ?? 0))
    .find((difference) => difference !== 0) ?? 0
export const versionInRange =
  (range: string) =>
  (version: string): TSettlement<boolean> => {
    const bounds = range.match(rangePattern)
    if (!bounds)
      return { status: 'error', error: new Error(rangeMessage(range)) }
    const candidate = version.match(versionPattern)
    if (!candidate) return { status: 'ok', data: false }
    const triple = candidate.slice(1, 4).map(Number)
    const lower = compareTriples(triple, bounds.slice(1, 4).map(Number))
    const upper = compareTriples(triple, bounds.slice(4, 7).map(Number))
    return {
      status: 'ok',
      data:
        (lower > 0 || (lower === 0 && !candidate[4])) &&
        (upper < 0 || (upper === 0 && Boolean(candidate[4]))),
    }
  }
const cell = (text: string): string => text.trim().replace(/^`|`$/g, '')
const tableValue = (skill: string, label: string): string => {
  const row = skill
    .split('\n')
    .map((line) => line.split('|'))
    .find((cells) => cells[0]?.trim() === '' && cells[1]?.trim() === label)
  return row?.[2] === undefined ? 'absent' : cell(row[2])
}
export const compatibilityFaults = ({
  manifest,
  skill,
  readme,
  versions,
}: Readonly<{
  manifest: unknown
  skill: string
  readme: string
  versions: readonly TCliVersion[]
}>): readonly string[] => {
  const parsed = compatibility(manifest)
  if (!parsed.success) return []
  const { cli, discoverySchema } = parsed.data
  const skillRange = tableValue(skill, 'Supported `crust` versions')
  const schema = tableValue(skill, 'Supported discovery schema version')
  return [
    ...(skillRange === cli
      ? []
      : [
          `supported crust range differs: package.json "${cli}", SKILL.md "${skillRange}"`,
        ]),
    ...(schema === String(discoverySchema)
      ? []
      : [
          `discovery schema version differs: package.json "${discoverySchema}", SKILL.md "${schema}"`,
        ]),
    ...(readme.includes(`\`${cli}\``)
      ? []
      : [`README.md does not state the supported crust range "${cli}"`]),
    ...(rangePattern.test(cli)
      ? versions.flatMap(({ source, version }) => {
          const result = versionInRange(cli)(version)
          return result.status === 'ok' && result.data
            ? []
            : [
                `crust ${version} (${source}) is outside the supported range "${cli}"`,
              ]
        })
      : [rangeMessage(cli)]),
  ]
}

const requiredCommands = [
  'npm install -g @polyn/pi-crust',
  'pi install npm:@polyn/pi-crust-skills',
  'claude plugin marketplace add losandes/pi-crust',
  'claude plugin install pi-crust@polyn',
  'npm pack @polyn/pi-crust-skills',
  'tar -xzf polyn-pi-crust-skills-*.tgz',
  'mkdir -p .agents/skills',
  'cp -R package/skills/pi-crust .agents/skills/pi-crust',
  'rm -r package polyn-pi-crust-skills-*.tgz',
]
const linkTargets = (readme: string): readonly string[] =>
  readme
    .split('\n')
    .reduce<Readonly<{ fence: string; targets: readonly string[] }>>(
      (state, line) => {
        const fence = line.match(/^\s*(`{3,}|~{3,})/)
        if (fence)
          return {
            targets: state.targets,
            fence: state.fence
              ? fence[1]?.startsWith(state.fence)
                ? ''
                : state.fence
              : (fence[1] ?? ''),
          }
        if (state.fence) return state
        return {
          fence: '',
          targets: [
            ...state.targets,
            ...[
              ...line.matchAll(/!?\[[^\]]*\]\(([^\s)]+)(?:\s+[^)]*)?\)/g),
            ].map((match) => match[1] ?? ''),
            ...[...line.matchAll(/^\s*\[[^\]]+\]:\s*(\S+)/g)].map(
              (match) => match[1] ?? '',
            ),
          ],
        }
      },
      { fence: '', targets: [] },
    ).targets
export const readmeFaults = ({
  readme,
  paths,
}: Readonly<{
  readme: string
  paths: readonly string[]
}>): readonly string[] => [
  ...requiredCommands
    .filter(
      (command) => !readme.split('\n').some((line) => line.trim() === command),
    )
    .map((command) => `README.md does not give the command: ${command}`),
  ...linkTargets(readme)
    .filter(
      (target) =>
        !(
          target.startsWith('https://') ||
          target.startsWith('#') ||
          paths.includes((target.split('#')[0] ?? '').replace(/^\.\//, ''))
        ),
    )
    .map(
      (target) =>
        `README.md link does not resolve in the archive and is not an https address: ${target}`,
    ),
]
export const licenseFaults = ({
  archive,
  repository,
}: Readonly<{ archive: string; repository: string }>): readonly string[] =>
  archive === repository
    ? []
    : ["LICENSE differs from the repository's LICENSE"]

const commandSchema = z.object({
  name: z.string(),
  source: z.string(),
  sourceInfo: z.object({ path: z.string(), source: z.string() }),
})
const listingSchema = z.object({
  type: z.literal('response'),
  command: z.literal('get_commands'),
  success: z.literal(true),
  data: z.object({ commands: z.array(commandSchema) }),
})
export const parseListing = (stdout: string): readonly TListedCommand[] =>
  stdout.split('\n').flatMap((line) => {
    const json = safeParseSettlement((): unknown => JSON.parse(line))
    const parsed = listingSchema.safeParse(
      json.status === 'ok' ? json.data : undefined,
    )
    return parsed.success ? parsed.data.data.commands : []
  })
export const listingFaults = ({
  exitCode,
  timedOut,
  stderr,
  commands,
  packageDir,
}: Readonly<{
  exitCode: number
  timedOut: boolean
  stderr: string
  commands: readonly TListedCommand[]
  packageDir: string
}>): readonly string[] => {
  if (timedOut) return ['pi did not answer get_commands within 60 seconds']
  if (exitCode !== 0)
    return [`pi exited ${exitCode} listing commands: ${stderr}`]
  const loaded = commands.filter(
    (command) => command.sourceInfo.source !== 'builtin',
  )
  return [
    ...(stderr.trim() ? [`pi reported while loading: ${stderr}`] : []),
    ...[
      {
        name: 'skill:pi-crust',
        source: 'skill',
        path: `${packageDir}/skills/pi-crust/SKILL.md`,
        label: 'skill:pi-crust',
      },
      {
        name: 'crust',
        source: 'extension',
        path: `${packageDir}/adapters/pi/extensions/crust/index.ts`,
        label: 'crust command',
      },
    ].flatMap(({ name, source, path, label }) => {
      const matches = loaded.filter((command) => command.name === name)
      return matches.length === 1 &&
        matches[0]?.source === source &&
        matches[0]?.sourceInfo.path === path
        ? []
        : [
            `expected one ${label} from ${path}, found ${matches.length}: ${matches.map((command) => command.sourceInfo.path).join(', ')}`,
          ]
    }),
    ...loaded
      .filter((command) => !['skill:pi-crust', 'crust'].includes(command.name))
      .map(
        (command) =>
          `unexpected command from outside the archive: ${command.name} (${command.sourceInfo.path})`,
      ),
  ]
}
export const installFaults = ({
  what,
  exitCode,
  output,
}: Readonly<{
  what: 'pi install' | 'npm install of the crust archive'
  exitCode: number
  output: string
}>): readonly string[] => (exitCode === 0 ? [] : [`${what} failed: ${output}`])
export const readCrustVersion = ({
  exitCode,
  output,
}: Readonly<{ exitCode: number; output: string }>): TSettlement<string> => {
  const version =
    exitCode === 0
      ? output.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/)?.[0]
      : undefined
  return version
    ? { status: 'ok', data: version }
    : {
        status: 'error',
        error: new Error(`crust --version printed no version: ${output}`),
      }
}
