import { expect, test } from 'bun:test'
import {
  envExampleFaults,
  FRESH_INSTALL_FILES,
  installFaults,
  type TFreshInstall,
} from './install-faults'

const NAMES = [
  'CRUST_SKIP_MACHINE_CONFIG',
  'CRUST_MACHINE_CONFIG',
  'CRUST_DATA_DIR',
]
const example = `# Copy to .env.local\n${NAMES.map((name) => `# ${name}=value`).join('\n')}`
const reference =
  '### Variables you can set\n' +
  NAMES.map((name) => `| \`${name}\` | meaning |`).join('\n')

for (const [name, seen, expected] of [
  ['matching', { example, reference }, []],
  [
    'example only',
    { example: `${example}\n# EXTRA=value`, reference },
    ['example variable not in reference: EXTRA'],
  ],
  [
    'reference only',
    { example, reference: `${reference}\n| \`EXTRA\` | meaning |` },
    ['reference variable not in example: EXTRA'],
  ],
  [
    'header',
    { example: example.replace('.env.local', 'elsewhere'), reference },
    ['example header must name .env.local'],
  ],
  [
    'internal',
    { example: `${example}\n# CRUST_UI_HOST=value`, reference },
    [
      'example variable not in reference: CRUST_UI_HOST',
      'internal variable in example: CRUST_UI_HOST',
    ],
  ],
  [
    'required',
    {
      example: '# Copy to .env.local\n# OTHER=value',
      reference:
        '### Variables you can set\n| `OTHER` | meaning |\n## End\n| `NOT_PUBLIC` | x |',
    },
    NAMES.map((name) => `required variable missing from example: ${name}`),
  ],
] as const) {
  test(
    [
      `given ${name} environment lists`,
      `when compared`,
      `it should report exactly the drift`,
    ].join(', '),
    () => {
      // given
      // when
      const actual = envExampleFaults(seen)
      // then
      expect(actual).toEqual(expected)
    },
  )
}

const TEMPLATE =
  '# [tasks.verify]\n# when = [{ on = "change", skip = ["diagnose"] }]\n# run = "<command>"\n'
const valid = (): TFreshInstall => ({
  files: FRESH_INSTALL_FILES.toReversed(),
  installed: TEMPLATE,
  template: TEMPLATE,
  example: 'example',
  exampleTemplate: 'example',
})

for (const [name, transform, message] of [
  [
    'extra file',
    (value: TFreshInstall) => ({
      ...value,
      files: [...value.files, '.pi-crust/config/extra'],
    }),
    'fresh install files differ',
  ],
  [
    'missing file',
    (value: TFreshInstall) => ({ ...value, files: value.files.slice(1) }),
    'fresh install files differ',
  ],
  [
    'changed bytes',
    (value: TFreshInstall) => ({
      ...value,
      installed: `${value.installed}# changed\n`,
    }),
    'differs from templates',
  ],
  [
    'changed example',
    (value: TFreshInstall) => ({ ...value, example: 'outdated' }),
    '.env.pi-crust.example differs from templates/project/env.pi-crust.example',
  ],
  [
    'parse failure',
    (value: TFreshInstall) => ({ ...value, installed: '[broken' }),
    'not valid TOML',
  ],
  [
    'active settings',
    (value: TFreshInstall) => ({
      ...value,
      installed: `${value.installed}poll_ms = 250\n`,
    }),
    'must parse to an empty document',
  ],
  [
    'no task header',
    (value: TFreshInstall) => ({
      ...value,
      installed: value.installed.replace('# [tasks.verify]', '# task'),
    }),
    'no commented example task',
  ],
  [
    'no trigger',
    (value: TFreshInstall) => ({
      ...value,
      installed: value.installed.replace('on = "change"', 'before = "build"'),
    }),
    'no commented change or deliver',
  ],
  [
    'empty skip',
    (value: TFreshInstall) => ({
      ...value,
      installed: value.installed.replace('skip = ["diagnose"]', 'skip = []'),
    }),
    'no commented non-empty skip',
  ],
] as const) {
  test(
    [
      `given a fresh install with ${name}`,
      'when install invariants are checked',
      `it should report ${message}`,
    ].join(', '),
    () => {
      // given
      const install = transform(valid())
      // when
      const actual = installFaults(install)
      // then
      expect(actual.some((fault) => fault.includes(message))).toBe(true)
    },
  )
}

for (const installed of [
  TEMPLATE,
  '# [tasks.verify]\n# when = [{ on = "deliver" }]\n# skip = ["test-tdd"]\n',
]) {
  test(
    [
      'given an empty TOML file with commented task examples',
      'when checked against the exact fresh-install file set',
      'it should accept it independent of file traversal order',
    ].join(', '),
    () => {
      // given
      const install = { ...valid(), installed, template: installed }
      // when
      const actual = installFaults(install)
      // then
      expect(actual).toEqual([])
    },
  )
}
