import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import crust from '../../packages/crust/package.json'
import skills from '../../packages/skills/package.json'

const skillGuidance = readFileSync(
  new URL('../../packages/skills/skills/pi-crust/SKILL.md', import.meta.url),
  'utf8',
)
const statedIn = (label: string): string | undefined =>
  skillGuidance
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .find((cells) => cells[1] === label)?.[2]
    ?.replaceAll('`', '')

test(
  [
    'given the skill package manifest and the skill guidance',
    'when reading the supported crust range and discovery schema',
    'it should state the same values in both',
  ].join(', '),
  () => {
    // given
    const { cli, discoverySchema } = skills.crustCompatibility
    // when
    const range = statedIn('Supported `crust` versions')
    const schema = statedIn('Supported discovery schema version')
    // then
    expect({ range, schema }).toEqual({
      range: cli,
      schema: String(discoverySchema),
    })
  },
)

test(
  [
    'given the command line in this repository',
    'when comparing its version with the range the skill supports',
    'it should be inside that range',
  ].join(', '),
  () => {
    // given
    const range = skills.crustCompatibility.cli
    // when
    const supported = Bun.semver.satisfies(crust.version, range)
    // then
    expect({ version: crust.version, range, supported }).toEqual({
      version: crust.version,
      range,
      supported: true,
    })
  },
)
