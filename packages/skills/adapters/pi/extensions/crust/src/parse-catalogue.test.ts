import { expect, test } from 'bun:test'
import manifest from '../../../../../package.json'
import {
  parseCatalogue,
  SUPPORTED_DISCOVERY_SCHEMA,
} from './parse-catalogue.ts'

const catalogue = {
  schema_version: 1,
  lifecycles: [
    {
      name: 'review-change',
      description: 'Inspect and review an existing change.',
      stages: [
        { name: 'inspect', strategy: 'serial', activities: ['scout'] },
        {
          name: 'review',
          strategy: 'concurrent',
          activities: ['code-review', 'outcome-review'],
        },
        {
          name: 'deliver',
          strategy: 'serial',
          activities: ['gh-pull-request'],
        },
      ],
    },
  ],
  planners: [
    { name: 'triage', description: 'Recommend a chain without running it.' },
  ],
  activities: [
    { name: 'scout', description: 'Find the relevant code.', hidden: false },
    {
      name: 'code-review',
      description: "Review the change's conventions.",
      hidden: false,
    },
    {
      name: 'outcome-review',
      description: 'Review the requested outcome.',
      hidden: true,
    },
  ],
  terminal: [
    {
      name: 'gh-pull-request',
      description: 'Open or update the pull request.',
    },
  ],
}
for (const extra of [
  {},
  { future: true, planners: 'not read', terminal: 'not read' },
]) {
  test(
    [
      `given a versioned catalogue with extra fields ${JSON.stringify(extra)}`,
      'when parsing',
      'it should keep ordered visible names only',
    ].join(', '),
    () => {
      // given
      const input = JSON.stringify({ ...catalogue, ...extra })
      // when
      const actual = parseCatalogue(input)
      // then
      expect(actual).toEqual({
        status: 'ok',
        data: {
          lifecycles: [
            {
              name: 'review-change',
              description: 'Inspect and review an existing change.',
            },
          ],
          activities: [
            { name: 'scout', description: 'Find the relevant code.' },
            {
              name: 'code-review',
              description: "Review the change's conventions.",
            },
          ],
        },
      })
    },
  )
}
for (const [name, input] of [
  ['unsupported schema', JSON.stringify({ ...catalogue, schema_version: 2 })],
  ['invalid JSON', 'not JSON'],
  ['array', '[]'],
  ['null', 'null'],
  ['primitive', '42'],
  ['missing lifecycles', JSON.stringify({ schema_version: 1, activities: [] })],
  ['nonarray lifecycles', JSON.stringify({ ...catalogue, lifecycles: {} })],
  [
    'invalid lifecycle description',
    JSON.stringify({
      ...catalogue,
      lifecycles: [{ name: 'x', description: 1 }],
    }),
  ],
  [
    'invalid lifecycle name',
    JSON.stringify({
      ...catalogue,
      lifecycles: [{ name: 1, description: '' }],
    }),
  ],
  ['null lifecycle', JSON.stringify({ ...catalogue, lifecycles: [undefined] })],
  ['missing activities', JSON.stringify({ schema_version: 1, lifecycles: [] })],
  ['nonarray activities', JSON.stringify({ ...catalogue, activities: {} })],
  [
    'invalid activity hidden',
    JSON.stringify({
      ...catalogue,
      activities: [{ name: 'x', description: '', hidden: 'false' }],
    }),
  ],
  [
    'missing activity hidden',
    JSON.stringify({
      ...catalogue,
      activities: [{ name: 'x', description: '' }],
    }),
  ],
]) {
  test(
    [
      `given ${name}`,
      'when parsing the catalogue',
      'it should refuse the input',
    ].join(', '),
    () => {
      // given
      // when
      const result = parseCatalogue(input ?? '')
      // then
      expect(result).toEqual({
        status: 'error',
        error: 'catalogue-unavailable',
      })
    },
  )
}
test(
  [
    'given the compatibility declaration',
    'when comparing discovery schemas',
    'it should match the parser',
  ].join(', '),
  () => {
    // given
    // when
    const schema = manifest.crustCompatibility.discoverySchema
    // then
    expect(SUPPORTED_DISCOVERY_SCHEMA).toBe(schema)
  },
)
