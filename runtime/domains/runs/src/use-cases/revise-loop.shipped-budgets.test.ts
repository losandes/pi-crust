import { expect, test } from 'bun:test'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activityOrder } from '../../../../lib/contracts'
import {
  EMPTY_REPOSITORY_PATH,
  shippedConfig,
  shippedEnv,
} from '../../../../testing/shipped-layer'
import { loadConfigWithNotes } from '../../../config'
import { loadLifecycles } from '../../../planning'
import { reviewGroups, reviserFor } from './revise-loop'

const examples = join(
  import.meta.dir,
  '../../../../../templates/machine/config',
)
const configurations = [
  'shipped',
  ...readdirSync(examples).filter((name) =>
    /^crust\.activities\.example\..*\.toml$/.test(name),
  ),
]

for (const configuration of configurations) {
  test(
    [
      `given shipped configuration with ${configuration} @SC6`,
      'when every shipped Lifecycle review group resolves its writer',
      'it should give each review at least the writer budget',
    ].join(', '),
    () => {
      // given
      const directory = mkdtempSync(join(tmpdir(), 'crust-review-budgets-'))
      try {
        if (configuration !== 'shipped')
          copyFileSync(
            join(examples, configuration),
            join(directory, 'crust.activities.toml'),
          )
        const cfg =
          configuration === 'shipped'
            ? shippedConfig()
            : loadConfigWithNotes(EMPTY_REPOSITORY_PATH, {
                ...shippedEnv(),
                CRUST_MACHINE_CONFIG: directory,
              }).config
        // when
        const shortfalls = loadLifecycles(cfg).flatMap((lifecycle) => {
          const names = activityOrder(lifecycle).filter((name) =>
            cfg.activities.some((one) => one.name === name),
          )
          return reviewGroups(names, cfg).flatMap((group) => {
            const writer = reviserFor(cfg, names, group)
            return group.members.flatMap((name) => {
              const review = cfg.activities.find((one) => one.name === name)
              return writer !== undefined &&
                review !== undefined &&
                review.attempts < writer.attempts
                ? [
                    `${lifecycle.name}: ${name} (${review.attempts}) < ${writer.name} (${writer.attempts})`,
                  ]
                : []
            })
          })
        })
        // then
        expect(shortfalls).toEqual([])
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    },
  )
}
