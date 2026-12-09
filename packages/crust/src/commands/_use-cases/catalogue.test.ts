import { expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { loadConfig } from '../../domains/config'
import { layersFixture } from '../../testing/config-layers'
import {
  EMPTY_REPOSITORY_PATH,
  withShippedPackage,
} from '../../testing/shipped-layer'
import type { TCatalogue } from './catalogue'
import {
  catalogueDocument,
  catalogueOf,
  checkedCatalogueDocument,
  describeCatalogue,
  renderCatalogue,
} from './catalogue'

test(
  [
    'given @SC9 merged custom entries and ordered Stages',
    'when projecting the catalogue',
    'it should preserve canonical names descriptions visibility and terminal placement',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'package/crust.activities.toml':
        '[activities.build]\npurpose = "old"\naliases = ["make"]\nwrites = ["a"]\n[activities.review]\nwrites = ["b"]\n[planners.operator]\nwrites = []\n[planners.triage]\nwrites = []\n[terminal.gh-pull-request]\nwrites = []\n',
      'machine/crust.activities.toml':
        '[activities.build]\npurpose = "later"\nhidden = true\n[activities.machine-only]\nwrites = []\n',
    })
    writeFileSync(
      f.repositoryPath,
      '[activities.repo-only]\nwrites = []\n[lifecycles.custom]\nstages = [{ name = "parallel", concurrent = ["make", "review"] }, { name = "finish", serial = ["gh-pull-request"] }]\n',
    )
    const cfg = loadConfig(f.repositoryPath, f.env)
    // when
    const result = checkedCatalogueDocument(cfg)
    // then
    expect(result.status).toBe('ok')
    if (result.status === 'error') return
    const actual = result.data
    expect(actual.lifecycles).toEqual([
      {
        name: 'custom',
        description: '',
        stages: [
          {
            name: 'parallel',
            strategy: 'concurrent',
            activities: ['build', 'review'],
          },
          {
            name: 'finish',
            strategy: 'serial',
            activities: ['gh-pull-request'],
          },
        ],
      },
    ])
    expect(actual.activities.map((entry) => entry.name)).toEqual([
      'build',
      'review',
      'machine-only',
      'repo-only',
    ])
    expect(actual.activities[0]).toEqual({
      name: 'build',
      description: 'later',
      hidden: true,
    })
    expect(actual.activities[1]?.description).toBe('')
    expect(actual.terminal.map((entry) => entry.name)).toEqual([
      'gh-pull-request',
    ])
    expect(describeCatalogue(actual).activities[0]?.detail).toBe(
      'later (hidden from menus)',
    )
  },
)

test(
  [
    'given @SC9 @SC10 empty or invalid Lifecycle references',
    'when checking rather than merely describing',
    'it should preserve empty categories and report every unknown Stage',
  ].join(', '),
  () => {
    // given
    using f = layersFixture()
    const cfg = loadConfig(f.repositoryPath, f.env)
    // when
    const empty = checkedCatalogueDocument(cfg)
    writeFileSync(
      f.repositoryPath,
      '[lifecycles.bad]\nstages = [{ name = "one", serial = ["missing"] }, { name = "two", serial = ["other"] }]\n',
    )
    const bad = loadConfig(f.repositoryPath, f.env)
    // then
    expect(empty.status).toBe('ok')
    if (empty.status === 'ok') expect(empty.data.lifecycles).toEqual([])
    expect(catalogueDocument(bad).lifecycles).toHaveLength(1)
    const invalid = checkedCatalogueDocument(bad)
    expect(invalid.status).toBe('error')
    if (invalid.status === 'error')
      expect(invalid.error.message).toBe(
        "lifecycle configuration cannot run:\n  bad: stage 'one' names unknown activity(s): missing\n  bad: stage 'two' names unknown activity(s): other",
      )
  },
)

test(
  [
    'given @SC10 concurrent Activities with overlapping writes',
    'when checking the catalogue',
    'it should settle the existing Lifecycle validation failure',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'machine/crust.activities.toml':
        '[activities.first]\nwrites = ["shared/"]\n[activities.second]\nwrites = ["shared/"]\n',
    })
    writeFileSync(
      f.repositoryPath,
      '[lifecycles.bad]\nstages = [{ name = "work", concurrent = ["first", "second"] }]\n',
    )
    const cfg = loadConfig(f.repositoryPath, f.env)
    // when
    const actual = checkedCatalogueDocument(cfg)
    // then
    expect(actual.status).toBe('error')
    if (actual.status === 'error')
      expect(actual.error.message).toBe(
        "lifecycle configuration cannot run:\n  bad: stage 'work' runs 'first' and 'second' concurrently, but both may write shared/ — one would be overwriting the other, and neither could be held responsible",
      )
  },
)

const SHIPPED_CONFIG = EMPTY_REPOSITORY_PATH

test(
  [
    'given @SC11 a package Planner and a later machine Planner',
    'when listing the merged catalogue',
    'it should preserve the loader order instead of reordering the closed set',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'package/crust.activities.toml':
        '[planners.triage]\nwrites = []\n[terminal.gh-pull-request]\nwrites = []\n',
      'machine/crust.activities.toml': '[planners.operator]\nwrites = []\n',
    })
    // when
    const actual = catalogueOf(f.repositoryPath, f.env)
    // then
    expect(actual.planners.map((entry) => entry.name)).toEqual([
      'triage',
      'operator',
    ])
  },
)

test(
  [
    'given catalogue::catalogueOf',
    'when read against the shipped config',
    'it should list gh-pull-request under terminal',
  ].join(', '),
  () => {
    // given
    // when
    const actual = withShippedPackage(() => catalogueOf(SHIPPED_CONFIG))

    // then
    expect(actual.terminal.map((entry) => entry.name)).toEqual([
      'gh-pull-request',
    ])
    expect(actual.terminal[0]?.detail).not.toEqual('')
  },
)

test(
  [
    'given catalogue::renderCatalogue',
    'when a catalogue has entries in every section',
    'it should print each section with its own how-to line',
  ].join(', '),
  () => {
    // given
    const catalogue: TCatalogue = {
      lifecycles: [{ name: 'sdlc', detail: 'the standard chain' }],
      planners: [{ name: 'triage', detail: 'it recommends a chain and stops' }],
      activities: [
        { name: 'build', detail: 'write the code' },
        { name: 'secret', detail: 'internal (hidden from menus)' },
      ],
      terminal: [{ name: 'gh-pull-request', detail: 'opens the PR' }],
    }

    // when
    const actual = renderCatalogue(catalogue)

    // then
    expect(actual).toContain('lifecycles')
    expect(actual).toContain('sdlc')
    expect(actual).toContain('planners')
    expect(actual).toContain('triage')
    expect(actual).toContain('activities')
    expect(actual).toContain('build')
    expect(actual).toContain('terminal')
    expect(actual).toContain('gh-pull-request')
  },
)

test(
  [
    'given catalogue::renderCatalogue',
    'when a section has no entries at all',
    'it should print (none) rather than an empty section',
  ].join(', '),
  () => {
    // given
    const catalogue: TCatalogue = {
      lifecycles: [],
      planners: [],
      activities: [],
      terminal: [],
    }

    // when
    const actual = renderCatalogue(catalogue)

    // then
    expect(actual).toContain('(none)')
  },
)

test(
  [
    'given @SC5 @SC14 a machine-only lifecycle and an Activity missing prompts',
    'when listing a repository catalogue',
    'it should list the lifecycle without validating unused prompts',
  ].join(', '),
  () => {
    // given
    using f = layersFixture({
      'machine/crust.lifecycles.toml':
        '[lifecycles.machine-only]\nstages = [{ name = "work", serial = ["spike"] }]\n',
      'machine/crust.activities.toml':
        '[activities.spike]\nwrites = []\nprompts = "missing"\n',
    })
    // when
    const actual = catalogueOf(f.repositoryPath, f.env)
    // then
    expect(actual.lifecycles.map((entry) => entry.name)).toContain(
      'machine-only',
    )
    expect(actual.activities.map((entry) => entry.name)).toContain('spike')
  },
)
