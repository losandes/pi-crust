import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { z } from 'zod'

const stepSchema = z.object({
  name: z.string().optional(),
  run: z.string().optional(),
  if: z.string().optional(),
  'continue-on-error': z.boolean().optional(),
})
const workflow = z
  .object({
    jobs: z.object({
      publish: z.object({
        env: z.record(z.string(), z.unknown()),
        steps: z.array(stepSchema),
      }),
    }),
  })
  .parse(
    Bun.YAML.parse(
      readFileSync(
        new URL('../.github/workflows/publish.yml', import.meta.url),
        'utf8',
      ),
    ),
  )

// These are the four command-line-only step bodies before product selection was added.
const crustBodies = [
  'mise run build:package',
  'npm pack ./packages/crust/dist --pack-destination "$RUNNER_TEMP"',
  'mise install "node@$RELEASE_MIN_NODE"\nbun packages/crust/build/check-package.ts \\\n  --archive "$RUNNER_TEMP/$RELEASE_ARCHIVE" \\\n  --node-bin "$(mise where "node@$RELEASE_MIN_NODE")/bin"\n',
  'git config user.name "github-actions[bot]"\ngit config user.email "41898282+github-actions[bot]@users.noreply.github.com"\ngit add --all --force -- packages/crust/dist\ngit add -- packages/crust/package.json\ngit commit -m "chore(release): $RELEASE_VERSION"\ngit push --dry-run origin "HEAD:refs/heads/$RELEASE_BRANCH"\n',
]
for (const product of ['crust', 'skills'] as const)
  test(
    [
      `given a ${product} release`,
      'when selecting its workflow steps',
      'it should check only its own archive before publishing and pushing once',
    ].join(', '),
    () => {
      // given
      const condition = `env.RELEASE_PRODUCT == '${product}'`
      const all = workflow.jobs.publish.steps
      // when
      const steps = all.filter((step) => !step.if || step.if === condition)
      const names = steps
        .map((step) => step.name)
        .filter((name) => name !== undefined)
      const scripts = steps.map((step) => step.run ?? '')
      const runLines = scripts
        .flatMap((script) => script.split('\n'))
        .map((line) => line.trim())
      // then
      expect(
        all.every(
          (step) =>
            step['continue-on-error'] === undefined &&
            (!step.if ||
              [
                "env.RELEASE_PRODUCT == 'crust'",
                "env.RELEASE_PRODUCT == 'skills'",
              ].includes(step.if)),
        ),
      ).toBe(true)
      expect(names).toEqual([
        'Install dependencies',
        'Plan the release',
        'Confirm the release targets a branch',
        'Set the version from the release tag',
        'Install Chromium for the browser-driven tests',
        'Check the code',
        ...(product === 'crust'
          ? [
              'Build the package',
              'Pack the archive',
              'Check the archive under the minimum Node without bun',
              'Commit the distribution and the version',
            ]
          : [
              'Pack the skills archive',
              'Install the pinned Pi',
              'Check the skills archive and load it in Pi',
              'Commit the skills version',
            ]),
        'Dry-run the publication',
        'Publish to npm',
        'Push the release commit',
      ])
      expect(
        runLines.filter(
          (line) =>
            line.startsWith('npm publish ') && !line.includes('--dry-run'),
        ),
      ).toEqual([
        'npm publish "$RUNNER_TEMP/$RELEASE_ARCHIVE" --tag "$RELEASE_DIST_TAG"',
      ])
      expect(
        runLines.filter(
          (line) => line.startsWith('git push ') && !line.includes('--dry-run'),
        ),
      ).toEqual(['git push origin "HEAD:refs/heads/$RELEASE_BRANCH"'])
      expect(steps.at(-1)?.run).toBe(
        'git push origin "HEAD:refs/heads/$RELEASE_BRANCH"',
      )
      expect(scripts).toContain(
        'npm --prefix "$RELEASE_PACKAGE_DIR" version "$RELEASE_VERSION" --no-git-tag-version --allow-same-version',
      )
      if (product === 'skills') {
        expect(scripts.join('\n')).not.toMatch(
          /packages\/crust|build:package|RELEASE_MIN_NODE/,
        )
        expect(workflow.jobs.publish.env.PI_VERSION).toBe('1.4.0')
        expect(scripts).toContain(
          'npm pack ./packages/skills --pack-destination "$RUNNER_TEMP"',
        )
        expect(scripts).toContain(
          'npm install --prefix "$RUNNER_TEMP/pi" "@earendil-works/pi-coding-agent@$PI_VERSION"',
        )
        expect(
          scripts.some(
            (script) =>
              script.includes('bun tools/skills-package/check-package.ts') &&
              script.includes('--archive "$RUNNER_TEMP/$RELEASE_ARCHIVE"') &&
              script.includes('--pi "$RUNNER_TEMP/pi/node_modules/.bin/pi"'),
          ),
        ).toBe(true)
      } else {
        expect(scripts.join('\n')).not.toContain('packages/skills')
        expect(scripts).toEqual(expect.arrayContaining(crustBodies))
      }
    },
  )
