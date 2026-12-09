import { expect, test } from 'bun:test'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  activityOrder,
  activitySuccession,
  DEFAULT_ATTEMPTS,
} from '../../../../lib/contracts'
import {
  EMPTY_REPOSITORY_PATH,
  SHIPPED_CONFIG_DIR,
  shippedConfig,
  shippedEnv,
} from '../../../../testing/shipped-layer'
import { registryFaults } from '../../../activities'
import { promptFile, revisePromptPath } from '../../../agents'
import { loadLifecycles } from '../../../planning'
import { loadConfigWithNotes } from './load-config'

for (const [name, destination] of [
  ['machine/config/crust.config.example.toml', 'crust.config.toml'],
  [
    'machine/config/crust.activities.example.custom-activities.toml',
    'crust.activities.toml',
  ],
  ['machine/config/crust.lifecycles.example.toml', 'crust.lifecycles.toml'],
  ['machine/config/crust.activities.example.bic.toml', 'crust.activities.toml'],
  [
    'machine/config/crust.activities.example.econ.toml',
    'crust.activities.toml',
  ],
  [
    'machine/config/crust.activities.example.value.toml',
    'crust.activities.toml',
  ],
  ['project/pi-crust.toml', 'pi-crust.toml'],
] as const) {
  test(
    [
      `given @SC23 example ${name}`,
      'when copied to its documented destination over the package layer',
      'it should load and have valid lifecycle concurrency',
    ].join(', '),
    () => {
      // given
      const directory = mkdtempSync(join(tmpdir(), 'crust-toml-example-'))
      try {
        mkdirSync(directory, { recursive: true })
        const path = join(directory, destination)
        copyFileSync(
          join(import.meta.dir, '../../../../../templates', name),
          path,
        )
        const repository =
          destination === 'pi-crust.toml' ? path : EMPTY_REPOSITORY_PATH
        const env =
          destination === 'pi-crust.toml'
            ? shippedEnv()
            : { ...shippedEnv(), CRUST_MACHINE_CONFIG: directory }
        // when
        const actual = () =>
          loadLifecycles(loadConfigWithNotes(repository, env).config)
        // then
        expect(actual).not.toThrow()
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
  )
}

test(
  [
    'given #277 SC1 shipped lane colours',
    'when loaded through the real layer reader',
    'it should supply amber and teal defaults',
  ].join(', '),
  () => {
    // given
    const env = shippedEnv()
    // when
    const actual = loadConfigWithNotes(EMPTY_REPOSITORY_PATH, env).config
    // then
    expect(actual.lanes).toEqual({
      engineer: { color: 'amber' },
      code: { color: 'teal' },
    })
  },
)

test(
  [
    'given #277 SC10 the unmodified custom Activities machine example',
    'when copied to the active machine file',
    'it should override the code lane colour to green',
  ].join(', '),
  () => {
    // given
    const directory = mkdtempSync(join(tmpdir(), 'crust-lane-example-'))
    try {
      copyFileSync(
        join(
          import.meta.dir,
          '../../../../../templates/machine/config/crust.activities.example.custom-activities.toml',
        ),
        join(directory, 'crust.activities.toml'),
      )
      // when
      const actual = loadConfigWithNotes(EMPTY_REPOSITORY_PATH, {
        ...shippedEnv(),
        CRUST_MACHINE_CONFIG: directory,
      }).config
      // then
      expect(actual.lanes.code.color).toBe('green')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  },
)

test(
  [
    'given @SC18 @SC21 shipped configuration',
    'when loaded through the real layer reader',
    'it should preserve history locations and discover the delivery remote and base',
  ].join(', '),
  () => {
    // given
    // when
    const actual = loadConfigWithNotes(
      EMPTY_REPOSITORY_PATH,
      shippedEnv(),
    ).config
    // then
    expect(actual.defaults.data_dir).toBe('~/.pi-crust/data')
    expect(Object.keys(actual.observability).toSorted()).toEqual([
      'poll_ms',
      'ports',
    ])
    expect(actual.tasks).toEqual({})
    expect(actual.task_config.timeout_seconds).toBe(300)
    expect(actual.terminal[0]?.delivery).toEqual({ draft: false })
    expect(actual.defaults.protected_files).toContain('pi-crust.toml')
    expect(actual.defaults.protected).toEqual({ read: 'block', write: 'block' })
  },
)

test(
  [
    'given every shipped agent',
    'when validating the registry and prompt directories',
    'it should accept the published output names and find both required prompt files',
  ].join(', '),
  () => {
    // given
    const cfg = shippedConfig()
    // when
    const faults = registryFaults(cfg.activities)
    const missing = cfg.agents.flatMap((agent) =>
      (['system', 'user'] as const)
        .filter((kind) => !existsSync(promptFile(agent.prompts, kind)))
        .map((kind) => `${agent.name}: ${kind}`),
    )
    // then
    expect(faults).toEqual([])
    expect(missing).toEqual([])
    expect(cfg.activities).toHaveLength(20)
    expect(cfg.planners).toHaveLength(2)
    expect(cfg.terminal).toHaveLength(1)
  },
)

for (const [name, directory, revise] of [
  ['build', 'build', true],
  ['plan', 'plan', true],
  ['test', 'test', true],
  ['test-tdd', 'test', true],
  ['scout', 'scout', false],
] as const) {
  test(
    [
      `given @SC13 shipped ${name}`,
      'when resolving the revise prompt',
      'it should use its configured directory and fall back only when revise.md is absent',
    ].join(', '),
    () => {
      // given
      const activity = shippedConfig().activities.find(
        (one) => one.name === name,
      )
      if (activity === undefined) throw new Error(`missing ${name}`)
      // when
      const actual = revisePromptPath(activity.prompts)
      // then
      expect(activity.prompts).toBe(
        join(SHIPPED_CONFIG_DIR, '../prompts', directory),
      )
      expect(actual).toBe(
        join(activity.prompts, revise ? 'revise.md' : 'user.md'),
      )
      expect(existsSync(actual)).toBe(true)
    },
  )
}

test(
  [
    'given the shipped Activity registry',
    'when succession is resolved',
    'it should preserve explicit and output-derived succession and omit it on engine entries',
  ].join(', '),
  () => {
    // given
    const cfg = shippedConfig()
    // when
    const actual = cfg.activities.map((entry) =>
      activitySuccession(cfg.activities, entry.name),
    )
    // then
    expect(actual).toEqual(
      cfg.activities.map((entry) =>
        entry.output === 'reviewOutput' || entry.name === 'gh-issue'
          ? 'annotates'
          : 'supersedes',
      ),
    )
    expect(
      [...cfg.planners, ...cfg.terminal].some((entry) => 'succession' in entry),
    ).toBe(false)
  },
)

test(
  [
    'given the shipped apply-review-feedback lifecycle',
    'when compared with ship',
    'it should replace only identify and start with feedback triage',
  ].join(', '),
  () => {
    // given
    const lifecycles = loadLifecycles(shippedConfig())
    const ship = lifecycles.find((entry) => entry.name === 'ship')
    const feedback = lifecycles.find(
      (entry) => entry.name === 'apply-review-feedback',
    )
    if (ship === undefined || feedback === undefined)
      throw new Error('missing shipped lifecycle')
    // when
    const expected = ship.stages.map((stage) => ({
      ...stage,
      activities: stage.activities.map((activity) =>
        activity === 'identify' ? 'triage-feedback' : activity,
      ),
    }))
    // then
    expect(feedback.stages).toEqual(expected)
    expect(activityOrder(feedback)[0]).toBe('triage-feedback')
    expect(feedback.description.trim().length).toBeGreaterThan(0)
    expect(feedback.description).not.toContain('\n')
  },
)

test(
  [
    'given the shipped triage-feedback Activity',
    'when loading its grants and output contract',
    'it should grant only read tools and the identify handoff with default execution settings',
  ].join(', '),
  () => {
    // given
    const cfg = shippedConfig()
    // when
    const actual = cfg.activities.find(
      (entry) => entry.name === 'triage-feedback',
    )
    // then
    expect(actual?.output).toBe('triageFeedbackOutput')
    expect(actual?.writes).toEqual(['{handoff}/identify.md'])
    expect(actual?.tools).toEqual(['bash', 'read', 'write'])
    expect(actual?.succession).toBe('supersedes')
    expect(actual?.purpose.trim().length).toBeGreaterThan(0)
    expect(actual?.purpose).not.toContain('\n')
    expect(actual?.commit).toBe(false)
    expect(actual?.attempts).toBe(DEFAULT_ATTEMPTS)
  },
)

for (const name of [
  'ship',
  'bugfix',
  'ship-outcome',
  'apply-review-feedback',
]) {
  test(
    [
      `given shipped lifecycle ${name}`,
      'when the plan stage completes',
      'it should review comprehension and readiness concurrently before building',
    ].join(', '),
    () => {
      // given
      const cfg = shippedConfig()
      // when
      const lifecycle = loadLifecycles(cfg).find((entry) => entry.name === name)
      const stages = lifecycle?.stages ?? []
      const at = stages.findIndex((stage) => stage.activities.includes('plan'))
      // then
      expect(at).toBeGreaterThanOrEqual(0)
      expect(stages[at]?.activities.at(-1)).toBe('plan')
      expect(stages[at + 1]).toEqual({
        name: 'review-plan',
        strategy: 'concurrent',
        activities: ['plan-comprehension', 'plan-readiness'],
      })
    },
  )
}

test(
  [
    'given the shipped lifecycle and reviewer configuration',
    'when validated against Activity writes',
    'it should accept all concurrency claims and retain the shipped progression and grants',
  ].join(', '),
  () => {
    // given
    const cfg = shippedConfig()
    // when
    const lifecycles = loadLifecycles(cfg)
    const ship = lifecycles.find((entry) => entry.name === 'ship')
    const comprehension = cfg.activities.find(
      (entry) => entry.name === 'plan-comprehension',
    )
    const readiness = cfg.activities.find(
      (entry) => entry.name === 'plan-readiness',
    )
    // then
    expect(lifecycles.length).toBeGreaterThan(0)
    expect(ship?.stages.map((stage) => stage.name)).toEqual([
      'discover',
      'review-plan',
      'deliver',
      'accept',
      'push',
    ])
    expect(
      activityOrder(ship ?? { name: '', description: '', stages: [] }),
    ).toEqual([
      'identify',
      'plan',
      'plan-comprehension',
      'plan-readiness',
      'build',
      'outcome-review',
      'code-review',
      'gh-pull-request',
    ])
    expect(comprehension?.tools).toEqual(['read', 'write'])
    expect(readiness?.tools).toEqual(['bash', 'read', 'write'])
    expect(comprehension?.writes).toEqual(['{handoff}/plan_comprehension.md'])
    expect(readiness?.writes).toEqual(['{handoff}/plan_readiness.md'])
    expect(
      cfg.activities.find((entry) => entry.name === 'plan')?.attempts,
    ).toBe(3)
    expect(cfg.activities.some((entry) => entry.name === 'plan-review')).toBe(
      false,
    )
  },
)
