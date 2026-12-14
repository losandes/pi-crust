import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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
  type TListedCommand,
  versionInRange,
} from './package-faults'

const paths = [
  'package.json',
  'README.md',
  'LICENSE',
  'skills/pi-crust/SKILL.md',
  'skills/pi-crust/cookbooks/start.md',
  'adapters/pi/extensions/crust/index.ts',
  'adapters/pi/extensions/crust/src/load.ts',
]
const manifest = {
  name: '@polyn/pi-crust-skills',
  publishConfig: { access: 'public' },
  pi: {
    skills: ['./skills/pi-crust'],
    extensions: ['./adapters/pi/extensions/crust/index.ts'],
  },
  crustCompatibility: { cli: '>=0.2.0 <1.0.0', discoverySchema: 1 },
}
const skill =
  '| Supported `crust` versions | `>=0.2.0 <1.0.0` |\n| Supported discovery schema version | `1` |'
const readme = readFileSync(
  join(import.meta.dir, '../../packages/skills/README.md'),
  'utf8',
)
const commands: readonly TListedCommand[] = [
  {
    name: 'skill:pi-crust',
    source: 'skill',
    sourceInfo: {
      path: '/archive/skills/pi-crust/SKILL.md',
      source: 'package',
    },
  },
  {
    name: 'crust',
    source: 'extension',
    sourceInfo: {
      path: '/archive/adapters/pi/extensions/crust/index.ts',
      source: 'package',
    },
  },
  {
    name: 'llama',
    source: 'extension',
    sourceInfo: { path: 'builtin:llama.cpp', source: 'builtin' },
  },
]

for (const argv of [
  ['--archive', 'a.tgz', '--pi', 'pi'],
  [
    '--node-bin',
    '/node',
    '--pi',
    'pi',
    '--crust-archive',
    'c.tgz',
    '--archive',
    'a.tgz',
  ],
])
  test(
    [
      'given valid archive arguments',
      `when parsing ${argv.join(' ')}`,
      'it should return the named paths',
    ].join(', '),
    () => {
      // given
      // when
      const actual = parseArgs(argv)
      // then
      expect(actual).toEqual({
        status: 'ok',
        data: {
          archive: 'a.tgz',
          pi: 'pi',
          crust: argv.includes('--node-bin')
            ? { archive: 'c.tgz', nodeBin: '/node' }
            : undefined,
        },
      })
    },
  )
for (const argv of [
  [],
  ['--archive', 'a'],
  ['--pi', 'pi'],
  ['--archive', 'a', '--pi'],
  ['--archive', '', '--pi', 'pi'],
  ['--archive', '--pi', 'pi'],
  ['--archive', 'a', '--pi', 'pi', '--archive', 'b'],
  ['--archive', 'a', '--pi', 'pi', '--unknown', 'x'],
  ['--archive', 'a', '--pi', 'pi', '--crust-archive', 'c'],
  ['--archive', 'a', '--pi', 'pi', '--node-bin', 'n'],
])
  test(
    [
      'given malformed archive arguments',
      `when parsing ${JSON.stringify(argv)}`,
      'it should return the usage error',
    ].join(', '),
    () => {
      // given
      // when
      const actual = parseArgs(argv)
      // then
      expect(actual.status).toBe('error')
      if (actual.status === 'error')
        expect(actual.error.message).toBe(
          'usage: bun tools/skills-package/check-package.ts --archive <path.tgz> --pi <pi executable> [--crust-archive <path.tgz> --node-bin <directory holding node and npm>]',
        )
    },
  )

for (const path of [
  'adapters/pi/extensions/crust/src/load.test.ts',
  'evals/scenario.toml',
  '.env',
  '.claude/skills/test/SKILL.md',
  'runtime/cli.js',
  'adapters/claude-code/README.md',
  'skills/pi-crust/cookbooks/deep/file.md',
  '/LICENSE',
  'skills/pi-crust/cookbooks/../file.md',
  'LICENSE/',
  './LICENSE',
  'skills\\pi-crust\\SKILL.md',
  'skills/pi-crust/cookbooks/draft.md',
])
  test(
    [
      'given a stray archive file',
      `when checking ${path}`,
      'it should name the unexpected path once',
    ].join(', '),
    () => {
      // given
      // when
      const actual = archiveFaults({
        paths: [...paths, path, path],
        tracked: paths,
      })
      // then
      expect(actual).toEqual([`unexpected archive path: ${path}`])
    },
  )
for (const path of paths)
  test(
    [
      'given an incomplete archive',
      `when ${path} is missing`,
      'it should name the missing path once',
    ].join(', '),
    () => {
      // given
      // when
      const actual = archiveFaults({
        paths: paths.filter((item) => item !== path),
        tracked: [...paths, ...paths],
      })
      // then
      expect(actual).toEqual([`missing archive path: ${path}`])
    },
  )
test(
  [
    'given a complete shipping shape with untracked root files',
    'when checking the archive',
    'it should accept the roots and tracked resources',
  ].join(', '),
  () => {
    // given
    const complete = [...paths, 'skills/pi-crust/references/reference.md']
    // when
    const actual = archiveFaults({
      paths: complete,
      tracked: complete.filter(
        (path) => !['README.md', 'LICENSE', 'package.json'].includes(path),
      ),
    })
    // then
    expect(actual).toEqual([])
  },
)
for (const value of [
  undefined,
  JSON.parse('null'),
  [],
  'manifest',
  1,
  new Date(),
])
  test(
    [
      'given a non-object manifest',
      `when checking ${String(value)}`,
      'it should report only the object fault',
    ].join(', '),
    () => {
      // given
      // when
      const actual = manifestFaults({ manifest: value, paths })
      // then
      expect(actual).toEqual(['manifest is not a JSON object'])
      expect(
        compatibilityFaults({ manifest: value, skill, readme, versions: [] }),
      ).toEqual([])
    },
  )
for (const row of [
  {
    value: { ...manifest, name: 'wrong' },
    faults: ['manifest name is "wrong", not "@polyn/pi-crust-skills"'],
  },
  {
    value: { ...manifest, name: undefined },
    faults: ['manifest name is "", not "@polyn/pi-crust-skills"'],
  },
  {
    value: { ...manifest, private: false },
    faults: ['manifest is marked private'],
  },
  {
    value: { ...manifest, private: undefined },
    faults: ['manifest is marked private'],
  },
  {
    value: { ...manifest, publishConfig: {} },
    faults: ['manifest publishConfig.access is not "public"'],
  },
  {
    value: { ...manifest, scripts: {} },
    faults: ['manifest declares scripts'],
  },
  ...['dependencies', 'peerDependencies', 'optionalDependencies'].map(
    (key) => ({
      value: { ...manifest, [key]: { '@polyn/pi-crust': '*' } },
      faults: ['manifest depends on @polyn/pi-crust'],
    }),
  ),
  ...[
    undefined,
    {},
    { cli: '', discoverySchema: 1 },
    { cli: '>=0.2.0 <1.0.0', discoverySchema: 1.1 },
  ].map((value) => ({
    value: { ...manifest, crustCompatibility: value },
    faults: ['manifest declares no crustCompatibility'],
  })),
  ...[undefined, [], 'skills', [1]].map((value) => ({
    value: { ...manifest, pi: { skills: value, extensions: value } },
    faults: [
      'manifest declares no pi.skills',
      'manifest declares no pi.extensions',
    ],
  })),
  ...[
    './missing',
    './',
    '/skills/pi-crust',
    '!skills/pi-crust',
    '+skills/pi-crust',
    '-skills/pi-crust',
    'skills/../pi-crust',
    'skills/*',
    'skills/?',
    'skills/[x]',
    'skills/{x}',
  ].map((entry) => ({
    value: { ...manifest, pi: { skills: [entry], extensions: [entry] } },
    faults: [
      `manifest pi.skills entry "${entry}" names no archive path`,
      `manifest pi.extensions entry "${entry}" names no archive path`,
    ],
  })),
])
  test(
    [
      'given an invalid manifest',
      `when checking ${JSON.stringify(row.value)}`,
      'it should report the specified faults',
    ].join(', '),
    () => {
      // given
      // when
      const actual = manifestFaults({ manifest: row.value, paths })
      // then
      expect(actual).toEqual(row.faults)
    },
  )
test(
  [
    'given directory and file resource entries',
    'when checking normalised entries',
    'it should resolve both against the archive',
  ].join(', '),
  () => {
    // given
    // when
    const actual = manifestFaults({
      manifest: {
        ...manifest,
        pi: {
          skills: ['./skills/pi-crust/'],
          extensions: ['./adapters/pi/extensions/crust/index.ts'],
        },
      },
      paths,
    })
    // then
    expect(actual).toEqual([])
  },
)
for (const [version, expected] of [
  ['0.2.0', true],
  ['0.3.0-rc.1', true],
  ['0.2.0-rc.1', false],
  ['0.1.99', false],
  ['1.0.0', false],
  ['1.0.0-rc.1', true],
  ['2.0.0', false],
  ['0.2', false],
  ['v0.2.0', false],
  ['0.2.0+build', false],
] as const)
  test(
    [
      'given the supported numeric range',
      `when comparing ${version}`,
      'it should respect bounds and prereleases',
    ].join(', '),
    () => {
      // given
      // when
      const actual = versionInRange('>=0.2.0 <1.0.0')(version)
      // then
      expect(actual).toEqual({ status: 'ok', data: expected })
    },
  )
for (const range of ['^0.2', '>=0.2.0 <1.0', ' >=0.2.0 <1.0.0'])
  test(
    [
      'given an unsupported range form',
      `when comparing ${range}`,
      'it should return the range error',
    ].join(', '),
    () => {
      // given
      // when
      const actual = versionInRange(range)('0.2.0')
      // then
      expect(actual.status).toBe('error')
      if (actual.status === 'error')
        expect(actual.error.message).toBe(
          `supported crust range "${range}" is not of the form ">=A.B.C <D.E.F"`,
        )
    },
  )
test(
  [
    'given differing startup guidance and installed versions',
    'when checking compatibility',
    'it should name both values and each incompatible version',
  ].join(', '),
  () => {
    // given
    const otherSkill = skill
      .replace('>=0.2.0 <1.0.0', '>=0.3.0 <2.0.0')
      .replace('`1`', '`2`')
    // when
    const actual = compatibilityFaults({
      manifest,
      skill: otherSkill,
      readme: '',
      versions: [
        { source: 'installed crust', version: '1.0.0' },
        { source: 'manifest', version: 'bad' },
      ],
    })
    // then
    expect(actual).toEqual([
      'supported crust range differs: package.json ">=0.2.0 <1.0.0", SKILL.md ">=0.3.0 <2.0.0"',
      'discovery schema version differs: package.json "1", SKILL.md "2"',
      'README.md does not state the supported crust range ">=0.2.0 <1.0.0"',
      'crust 1.0.0 (installed crust) is outside the supported range ">=0.2.0 <1.0.0"',
      'crust bad (manifest) is outside the supported range ">=0.2.0 <1.0.0"',
    ])
  },
)
test(
  [
    'given absent startup rows and an unsupported range',
    'when checking compatibility',
    'it should report absent values and one range fault',
  ].join(', '),
  () => {
    // given
    const value = {
      ...manifest,
      crustCompatibility: { cli: '^1', discoverySchema: 1 },
    }
    // when
    const actual = compatibilityFaults({
      manifest: value,
      skill: '',
      readme: '`^1`',
      versions: [
        { source: 'one', version: '1.0.0' },
        { source: 'two', version: '2.0.0' },
      ],
    })
    // then
    expect(actual).toEqual([
      'supported crust range differs: package.json "^1", SKILL.md "absent"',
      'discovery schema version differs: package.json "1", SKILL.md "absent"',
      'supported crust range "^1" is not of the form ">=A.B.C <D.E.F"',
    ])
  },
)
test(
  [
    'given malformed compatibility metadata',
    'when checking guidance',
    'it should leave the diagnostic to manifest validation',
  ].join(', '),
  () => {
    // given
    // when
    const actual = compatibilityFaults({
      manifest: {},
      skill: '',
      readme: '',
      versions: [],
    })
    // then
    expect(actual).toEqual([])
  },
)
test(
  [
    'given the repository package and guidance',
    'when checking compatibility and README instructions',
    'it should accept the published contract',
  ].join(', '),
  () => {
    // given
    const load = (path: string) =>
      readFileSync(join(import.meta.dir, '../..', path), 'utf8')
    const value = JSON.parse(load('packages/skills/package.json'))
    const version = JSON.parse(load('packages/crust/package.json')).version
    // when
    const actual = compatibilityFaults({
      manifest: value,
      skill: load('packages/skills/skills/pi-crust/SKILL.md'),
      readme,
      versions: [{ source: 'packages/crust/package.json', version }],
    })
    // then
    expect(actual).toEqual([])
    expect(readmeFaults({ readme, paths })).toEqual([])
  },
)
test(
  [
    'given a README without installation instructions',
    'when checking commands',
    'it should name every required command',
  ].join(', '),
  () => {
    // given
    // when
    const actual = readmeFaults({ readme: '', paths })
    // then
    expect(actual).toEqual(
      [
        'npm install -g @polyn/pi-crust',
        'pi install npm:@polyn/pi-crust-skills',
        'claude plugin marketplace add losandes/pi-crust',
        'claude plugin install pi-crust@polyn',
        'npm pack @polyn/pi-crust-skills',
        'tar -xzf polyn-pi-crust-skills-*.tgz',
        'mkdir -p .agents/skills',
        'cp -R package/skills/pi-crust .agents/skills/pi-crust',
        'rm -r package polyn-pi-crust-skills-*.tgz',
      ].map((command) => `README.md does not give the command: ${command}`),
    )
  },
)
test(
  [
    'given links inside and outside fenced examples',
    'when resolving inline image and reference targets',
    'it should report only unresolved document links',
  ].join(', '),
  () => {
    // given
    const text = `${readme}\n[ok](./LICENSE#notice) [ok](#top) [ok](https://example.com)\n[bad](docs/file.md) ![bad](http://example.com/image)\n[ref]: missing.md "Title"\n\`\`\`sh\n[ignored](ignored.md)\n\`\`\`\n~~~text\n[ignored](ignored.md)\n~~~\n`
    // when
    const actual = readmeFaults({ readme: text, paths })
    // then
    expect(actual).toEqual(
      ['docs/file.md', 'http://example.com/image', 'missing.md'].map(
        (target) =>
          `README.md link does not resolve in the archive and is not an https address: ${target}`,
      ),
    )
  },
)
for (const archive of ['MIT', 'changed'])
  test(
    [
      'given licence text',
      `when comparing ${archive}`,
      'it should require byte identity',
    ].join(', '),
    () => {
      // given
      // when
      const actual = licenseFaults({ archive, repository: 'MIT' })
      // then
      expect(actual).toEqual(
        archive === 'MIT'
          ? []
          : ["LICENSE differs from the repository's LICENSE"],
      )
    },
  )
test(
  [
    'given mixed RPC stdout lines',
    'when parsing successful command responses',
    'it should concatenate only wholly valid listings',
  ].join(', '),
  () => {
    // given
    const response = {
      type: 'response',
      command: 'get_commands',
      success: true,
      data: { commands },
    }
    const stdout = [
      'noise',
      '{}',
      'null',
      JSON.stringify({ ...response, success: false }),
      JSON.stringify({ ...response, command: 'other' }),
      JSON.stringify({
        ...response,
        data: { commands: [commands[0], { name: 'broken' }] },
      }),
      JSON.stringify(response),
      JSON.stringify(response),
    ].join('\n')
    // when
    const actual = parseListing(stdout)
    // then
    expect(actual).toEqual([...commands, ...commands])
  },
)
for (const row of [
  { exitCode: 0, timedOut: false, stderr: '', commands, expected: [] },
  {
    exitCode: 1,
    timedOut: true,
    stderr: 'bad',
    commands: [],
    expected: ['pi did not answer get_commands within 60 seconds'],
  },
  {
    exitCode: 1,
    timedOut: false,
    stderr: 'bad import',
    commands: [],
    expected: ['pi exited 1 listing commands: bad import'],
  },
  {
    exitCode: 0,
    timedOut: false,
    stderr: 'warning',
    commands,
    expected: ['pi reported while loading: warning'],
  },
  { exitCode: 0, timedOut: false, stderr: ' \n', commands, expected: [] },
  {
    exitCode: 0,
    timedOut: false,
    stderr: '',
    commands: [],
    expected: [
      'expected one skill:pi-crust from /archive/skills/pi-crust/SKILL.md, found 0: ',
      'expected one crust command from /archive/adapters/pi/extensions/crust/index.ts, found 0: ',
    ],
  },
  {
    exitCode: 0,
    timedOut: false,
    stderr: '',
    commands: [...commands, ...commands.slice(0, 1)],
    expected: [
      'expected one skill:pi-crust from /archive/skills/pi-crust/SKILL.md, found 2: /archive/skills/pi-crust/SKILL.md, /archive/skills/pi-crust/SKILL.md',
    ],
  },
  {
    exitCode: 0,
    timedOut: false,
    stderr: '',
    commands: commands.map((command) =>
      command.name === 'skill:pi-crust'
        ? {
            ...command,
            sourceInfo: { ...command.sourceInfo, path: '/other/SKILL.md' },
          }
        : command,
    ),
    expected: [
      'expected one skill:pi-crust from /archive/skills/pi-crust/SKILL.md, found 1: /other/SKILL.md',
    ],
  },
  {
    exitCode: 0,
    timedOut: false,
    stderr: '',
    commands: commands.map((command) =>
      command.name === 'crust' ? { ...command, source: 'prompt' } : command,
    ),
    expected: [
      'expected one crust command from /archive/adapters/pi/extensions/crust/index.ts, found 1: /archive/adapters/pi/extensions/crust/index.ts',
    ],
  },
  {
    exitCode: 0,
    timedOut: false,
    stderr: '',
    commands: [
      ...commands,
      {
        name: 'other',
        source: 'skill',
        sourceInfo: { path: '/other/SKILL.md', source: 'package' },
      },
    ],
    expected: [
      'unexpected command from outside the archive: other (/other/SKILL.md)',
    ],
  },
])
  test(
    [
      'given Pi loading results',
      `when checking ${JSON.stringify(row)}`,
      'it should enforce archive provenance and failure precedence',
    ].join(', '),
    () => {
      // given
      // when
      const actual = listingFaults({ ...row, packageDir: '/archive' })
      // then
      expect(actual).toEqual(row.expected)
    },
  )
for (const what of ['pi install', 'npm install of the crust archive'] as const)
  for (const exitCode of [0, 1])
    test(
      [
        'given an install result',
        `when ${what} exits ${exitCode}`,
        'it should carry failed installation output',
      ].join(', '),
      () => {
        // given
        // when
        const actual = installFaults({ what, exitCode, output: 'details' })
        // then
        expect(actual).toEqual(
          exitCode === 0 ? [] : [`${what} failed: details`],
        )
      },
    )
for (const row of [
  { exitCode: 0, output: '0.2.0\n', version: '0.2.0' },
  { exitCode: 0, output: 'crust 0.3.0-rc.1 then 0.4.0', version: '0.3.0-rc.1' },
  { exitCode: 1, output: '0.2.0', version: undefined },
  { exitCode: 0, output: 'no version', version: undefined },
])
  test(
    [
      'given installed crust output',
      `when reading ${JSON.stringify(row)}`,
      'it should settle the first successful version or diagnostic',
    ].join(', '),
    () => {
      // given
      // when
      const actual = readCrustVersion(row)
      // then
      if (row.version)
        expect(actual).toEqual({ status: 'ok', data: row.version })
      else {
        expect(actual.status).toBe('error')
        if (actual.status === 'error')
          expect(actual.error.message).toBe(
            `crust --version printed no version: ${row.output}`,
          )
      }
    },
  )
