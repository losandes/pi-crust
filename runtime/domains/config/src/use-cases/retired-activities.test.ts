import { expect, test } from 'bun:test'
import type { TLayerDocument } from './removed-settings'
import { retiredActivityFaults } from './retired-activities'

for (const name of ['document', 'ux-research']) {
  test(
    [
      `given @SC3 a model-only settings table for ${name}`,
      'when inspecting the configuration layers',
      'it should explain the file, table and both fixes',
    ].join(', '),
    () => {
      // given
      const layers = [
        {
          file: 'machine.toml',
          document: {
            activities: {
              [name]: { model: 'provider/model', thinking: 'high' },
            },
          },
        },
      ]
      // when
      const actual = retiredActivityFaults(layers)
      // then
      expect(actual).toEqual([
        `machine.toml: activities.${name} — pi-crust no longer ships the '${name}' Activity, so this table configures nothing it ships. Delete the table. To keep an Activity of your own under this name, give the table every field a new Activity needs, starting with \`writes\` (references/config.md, "Activities, Planners and terminal entries").`,
      ])
    },
  )
}

for (const { name, layers } of [
  {
    name: 'writes in the same table',
    layers: [
      { file: 'one', document: { activities: { document: { writes: [] } } } },
    ],
  },
  {
    name: 'writes in another layer',
    layers: [
      { file: 'one', document: { activities: { document: {} } } },
      {
        file: 'two',
        document: { activities: { document: { writes: ['docs/'] } } },
      },
    ],
  },
  {
    name: 'inherited writes',
    layers: [
      { file: 'one', document: { activities: { 'ux-research': {} } } },
      { file: 'two', document: { defaults: { writes: [] } } },
    ],
  },
  {
    name: 'no retired table',
    layers: [{ file: 'one', document: { activities: { build: {} } } }],
  },
  {
    name: 'non-table documents',
    layers: [undefined, 42].map((document) => ({ file: 'one', document })),
  },
  {
    name: 'non-table activity values',
    layers: [
      {
        file: 'one',
        document: { activities: { document: 42, 'ux-research': [] } },
      },
    ],
  },
] satisfies readonly Readonly<{
  name: string
  layers: readonly TLayerDocument[]
}>[]) {
  test(
    [
      `given @SC3 ${name}`,
      'when inspecting the configuration layers',
      'it should allow the configuration to continue to normal validation',
    ].join(', '),
    () => {
      // given
      const documents = layers
      // when
      const actual = retiredActivityFaults(documents)
      // then
      expect(actual).toEqual([])
    },
  )
}

test(
  [
    'given @SC3 incomplete tables in multiple layers',
    'when inspecting the configuration layers',
    'it should return every fault in layer then retired-name order',
  ].join(', '),
  () => {
    // given
    const layers = ['machine', 'repository'].map((file) => ({
      file,
      document: { activities: { 'ux-research': {}, document: {} } },
    }))
    // when
    const actual = retiredActivityFaults(layers).map(
      (fault) => fault.split(' — ')[0],
    )
    // then
    expect(actual).toEqual([
      'machine: activities.document',
      'machine: activities.ux-research',
      'repository: activities.document',
      'repository: activities.ux-research',
    ])
  },
)
