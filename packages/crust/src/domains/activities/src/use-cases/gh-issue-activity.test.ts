import { expect, test } from 'bun:test'
import { DEFAULT_ATTEMPTS } from '../../../../lib/contracts'
import { shippedConfig } from '../../../../testing/shipped-layer'
import { loadLifecycles } from '../../../planning'
import { resolveActivities, resolvedNamed } from './activity-registry'
import { runnableActivities } from './resolve-activities'

/**
 * These read the shipped `crust.activities.toml` and `crust.lifecycles.toml`
 * rather than a fixture shaped like them, because they state what a stamp
 * installs: the shape of the `gh-issue` entry and of the Lifecycles that
 * name it.
 */
test(
  [
    'given use-cases/activities::runnableActivities',
    'when a chain names gh-issue by itself',
    'it should resolve it, proving --activities accepts the name',
  ].join(', '),
  () => {
    // given
    const given = shippedConfig()

    // when
    const actual = runnableActivities(['gh-issue'], given)

    // then
    expect(actual).toHaveLength(1)
  },
)

test(
  [
    'given use-cases/activity-registry::resolveActivities',
    'when the shipped gh-issue entry is resolved',
    'it should be reachable through bash, matching how gh is spawned',
  ].join(', '),
  () => {
    // given
    const given = resolveActivities(shippedConfig().activities)

    // when
    const actual = resolvedNamed(given, 'gh-issue')

    // then
    expect(actual?.config.tools).toContain('bash')
  },
)

test(
  [
    'given typedefs/activity::activityConfigSchema',
    'when the shipped gh-issue entry is parsed',
    'it should answer with ghIssueOutput',
  ].join(', '),
  () => {
    // given
    const given = shippedConfig().activities.find(
      (one) => one.name === 'gh-issue',
    )

    // when, then
    expect(given?.output).toBe('ghIssueOutput')
  },
)

test(
  [
    'given typedefs/activity::activityConfigSchema',
    'when the shipped gh-issue entry is parsed',
    'it should write only its own handoff document, so {{output_document}} resolves',
  ].join(', '),
  () => {
    // given
    const given = shippedConfig().activities.find(
      (one) => one.name === 'gh-issue',
    )

    // when, then
    expect(given?.writes).toEqual(['{handoff}/gh_issue.md'])
  },
)

test(
  [
    'given typedefs/activity::activityConfigSchema',
    'when the shipped gh-issue entry is parsed',
    'it should not commit, because its effect is external, not a repository change',
  ].join(', '),
  () => {
    // given
    const given = shippedConfig().activities.find(
      (one) => one.name === 'gh-issue',
    )

    // when, then
    expect(given?.commit).toBe(false)
    expect(given?.attempts).toBe(DEFAULT_ATTEMPTS)
  },
)

test(
  [
    'given use-cases/load-lifecycles::loadLifecycles',
    'when the shipped lifecycles are read',
    'it should file the issue directly after identifying the topic',
  ].join(', '),
  () => {
    // given
    const file = shippedConfig()
    const named = file.lifecycles.find((one) =>
      one.stages.some((stage) => stage.activities.includes('gh-issue')),
    )

    // when
    const actual = loadLifecycles(shippedConfig()).find(
      (one) => one.name === named?.name,
    )

    // then
    expect(actual?.stages).toEqual([
      {
        name: 'discover',
        strategy: 'serial',
        activities: ['identify'],
      },
      { name: 'file', strategy: 'serial', activities: ['gh-issue'] },
    ])
  },
)

test(
  [
    'given use-cases/load-lifecycles::loadLifecycles',
    'when the shipped lifecycles are read',
    'it should review bugfix plans while leaving de-risk unchanged',
  ].join(', '),
  () => {
    // given
    // when
    const actual = loadLifecycles(shippedConfig())
    const stagesOf = (name: string) =>
      actual.find((one) => one.name === name)?.stages.map((s) => s.activities)

    // then
    expect(stagesOf('bugfix')).toEqual([
      ['diagnose', 'plan'],
      ['plan-comprehension', 'plan-readiness'],
      ['build'],
      ['outcome-review', 'code-review'],
      ['gh-pull-request'],
    ])
    expect(stagesOf('de-risk')).toEqual([['identify'], ['plan', 'build']])
  },
)
