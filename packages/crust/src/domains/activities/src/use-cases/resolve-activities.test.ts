import { expect, test } from 'bun:test'
import type { TPiCrustConfig } from '../../../../lib/contracts'
import {
  crustConfigSchema,
  DEFAULT_ACTIVITY_OPTIONS,
} from '../../../../lib/contracts'
import { resolveActivities } from './activity-registry'
import {
  offeredActivities,
  requiredAgents,
  runnableActivities,
  terminalActivityFor,
  unknownActivityNames,
} from './resolve-activities'

test(
  [
    'given aliases and engine names',
    'when validating configured references',
    'it should canonicalize aliases and retain only unknown names',
  ].join(', '),
  () => {
    // given
    const cfg = crustConfigSchema.parse({
      activities: [{ name: 'build', aliases: ['make'], prompts: 'p' }],
    })
    // when
    const actual = unknownActivityNames(cfg.activities, [
      'make',
      'triage',
      'gh-pull-request',
      'import',
      'missing',
    ])
    // then
    expect(actual).toEqual(['missing'])
  },
)

const prompts = 'p'

test(
  [
    'given a repository reviewer with only a name, prompts and reviewOutput',
    'when resolving it',
    'it should receive verdict consistency without configuring checks',
  ].join(', '),
  () => {
    // given
    const config = crustConfigSchema.parse({
      activities: [{ name: 'custom-review', prompts, output: 'reviewOutput' }],
    })
    // when
    const actual = resolveActivities(config.activities)[0]?.gates.map(
      (gate) => gate.name,
    )
    // then
    expect(actual).toEqual([
      'artifacts_exist',
      'files_non_empty',
      'json_parses',
      'verdict_consistent',
    ])
  },
)

const anActivity = (
  name: string,
  extra: Readonly<Record<string, unknown>> = {},
) => ({
  name,
  purpose: `Do the ${name} work and report it`,
  prompts: prompts,
  writes: [`{handoff}/${name}.md`],
  ...extra,
})

const aConfig = (
  activities: readonly Readonly<Record<string, unknown>>[],
  extra: Readonly<Record<string, unknown>> = {},
): TPiCrustConfig =>
  crustConfigSchema.parse({
    activities,
    agents: activities,
    planners: [
      {
        name: 'operator',
        purpose: 'Choose the chain',
        prompts: prompts,
        writes: [],
      },
      {
        name: 'triage',
        purpose: 'Choose the chain and hand it back',
        prompts: prompts,
        writes: [],
      },
    ],
    ...extra,
  })

test(
  [
    'given a chain naming the engine import',
    'when resolving runnable Activities',
    'it should refuse the chain and name import',
  ].join(', '),
  () => {
    // given
    const given = aConfig([anActivity('build', { output: 'buildOutput' })])

    // when
    const actual = () => runnableActivities(['import'], given)

    // then
    expect(actual).toThrow('import')
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when the registry declares an Activity',
    'it should own its activity run itself, because an Activity IS an agent',
  ].join(', '),
  () => {
    // given
    const given = aConfig([
      anActivity('plan', { output: 'planOutput' }),
      anActivity('build', {
        output: 'buildOutput',
        attempts: 3,
        commit: true,
      }),
    ])

    // when
    const actual = runnableActivities(['plan', 'build'], given)

    // then — no performer to bridge to: the Activity is the owner
    expect(
      actual.map(
        (activity) => `${activity.params.kind}:${activity.params.owner}`,
      ),
    ).toEqual(['agent:plan', 'agent:build'])
    expect(actual[1]?.gates.map((gate) => gate.name)).toEqual([
      'artifacts_exist',
      'files_non_empty',
      'json_parses',
      'diff_matches_claims',
    ])
    expect(actual[1]?.attempts).toEqual(3)
    expect(actual[1]?.commit).toEqual(true)
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when a run was started with --commit false',
    'it should take committing away from an Activity that declared it',
  ].join(', '),
  () => {
    // given
    const given = aConfig([
      anActivity('build', { output: 'buildOutput', commit: true }),
    ])

    // when
    const actual = runnableActivities(['build'], given, { committing: false })

    // then
    expect(actual[0]?.commit).toEqual(false)
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when an Activity is named more than once',
    'it should number the repeats, which is what each budget is kept against',
  ].join(', '),
  () => {
    // given
    const given = aConfig([
      anActivity('build', { output: 'buildOutput' }),
      anActivity('review', { output: 'reviewOutput' }),
    ])

    // when
    const actual = runnableActivities(
      ['build', 'review', 'build', 'review'],
      given,
    )

    // then
    expect(actual.map((activity) => activity.instance)).toEqual([
      'build',
      'review',
      'build_2',
      'review_2',
    ])
    expect(actual.map((activity) => activity.name)).toEqual([
      'build',
      'review',
      'build',
      'review',
    ])
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when a chain mixes an alias with the canonical name it resolves to',
    'it should number both as instances of the one Activity, canonical throughout',
  ].join(', '),
  () => {
    // given
    /*
     * 'build' with alias 'b', rather than the spec's illustrative
     * 'gh-pr'/'gh-pull-request' pair: that pair names a reserved terminal
     * Activity, and any entry literally called 'gh-pull-request' is refused
     * by the existing terminal-name fault before aliasing ever runs.
     */
    const given = aConfig([
      anActivity('build', { output: 'buildOutput', aliases: ['b'] }),
    ])

    // when
    const actual = runnableActivities(['b', 'build'], given)

    // then \u2014 one assertion that is the trace name, the --resume skip key
    // and the attempt-budget key, because all three read params.name
    expect(actual.map((activity) => activity.params.name)).toEqual([
      'build',
      'build_2',
    ])
    expect(actual.map((activity) => activity.params.owner)).toEqual([
      'build',
      'build',
    ])
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when a name is not an Activity this repository offers',
    'it should throw and list the ones that are',
  ].join(', '),
  () => {
    // given
    const given = aConfig([anActivity('plan', { output: 'planOutput' })])

    // when, then
    expect(() => runnableActivities(['plan', 'deploy'], given)).toThrow(
      'deploy',
    )
    expect(() => runnableActivities(['plan', 'deploy'], given)).toThrow('plan')
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when a Planner is resolved',
    'it should carry the gate the engine owns rather than one a team declared',
  ].join(', '),
  () => {
    // given
    const given = aConfig([anActivity('plan', { output: 'planOutput' })])

    // when
    const actual = runnableActivities(['operator'], given)

    // then
    expect(actual[0]?.params.owner).toEqual('operator')
    expect(actual[0]?.gates.map((gate) => gate.name)).toEqual([
      'artifacts_exist',
      'files_non_empty',
      'json_parses',
      'steps_valid',
    ])
    expect(actual[0]?.commit).toEqual(false)
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when no --scope was given',
    'it should default to the empty selector so a activity can tell that apart from --scope main',
  ].join(', '),
  () => {
    // given
    // when
    // then
    expect(DEFAULT_ACTIVITY_OPTIONS.base).toEqual('')
  },
)

test(
  [
    'given use-cases/activities::runnableActivities',
    'when a terminal Activity is named',
    'it should throw rather than resolve it, because nothing in the fold may hold one',
  ].join(', '),
  () => {
    // given
    const given = aConfig([anActivity('build', { output: 'buildOutput' })])

    // when, then
    expect(() =>
      runnableActivities(['build', 'gh-pull-request'], given),
    ).toThrow('gh-pull-request')
  },
)

test(
  [
    'given use-cases/activities::terminalActivityFor',
    'when the Lifecycle names a terminal Activity with no entry under terminal:',
    'it should throw, naming the file the entry belongs in',
  ].join(', '),
  () => {
    // given
    const given = aConfig([anActivity('build', { output: 'buildOutput' })])

    // when, then
    expect(() =>
      terminalActivityFor('gh-pull-request', given, DEFAULT_ACTIVITY_OPTIONS),
    ).toThrow(
      /'gh-pull-request' has no \[terminal\.gh-pull-request\] table.*crust\.activities\.toml/,
    )
  },
)

test(
  [
    'given use-cases/activities::offeredActivities',
    'when the registry declares several Activities',
    'it should list their names in declared order',
  ].join(', '),
  () => {
    // given
    const given = aConfig([anActivity('design'), anActivity('build')])

    // when
    const actual = offeredActivities(given)

    // then
    expect(actual).toEqual(['design', 'build'])
  },
)

test(
  [
    'given use-cases/activities::terminalActivityFor',
    'when the name has a configured entry under terminal:',
    'it should resolve the terminal Activity rather than throwing',
  ].join(', '),
  () => {
    // given
    const given = aConfig([anActivity('build', { output: 'buildOutput' })], {
      terminal: [
        {
          name: 'gh-pull-request',
          purpose: 'Open the PR',
          prompts: prompts,
          writes: [],
        },
      ],
    })

    // when
    const activity = terminalActivityFor(
      'gh-pull-request',
      given,
      DEFAULT_ACTIVITY_OPTIONS,
    )

    // then
    expect(activity.name).toEqual('gh-pull-request')
  },
)

test(
  [
    'given use-cases/activities::requiredAgents',
    'when a chain names one Activity twice',
    'it should name each agent once, so validation does not repeat itself',
  ].join(', '),
  () => {
    // given
    const given = aConfig([
      anActivity('build', { output: 'buildOutput' }),
      anActivity('review', { output: 'reviewOutput' }),
    ])

    // when
    const actual = requiredAgents(
      runnableActivities(['build', 'review', 'build'], given),
    )

    // then
    expect(actual).toEqual(['build', 'review'])
  },
)
