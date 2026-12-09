#!/usr/bin/env bun
/**
 * typecheck-harness — check `packages/crust/src/extensions/` against the pi
 * this machine actually runs.
 *
 * Usage:
 *     bun <pi-crust>/tools/typecheck-harness.ts
 *
 * The extensions in that directory import `@earendil-works/*` and `typebox`,
 * which the pi host supplies to an extension at run time. They are not
 * dependencies of this repository, and declaring them would be worse than
 * leaving them out: npm's latest is 1.3.0 while this machine runs 1.1.0, so a
 * pinned copy would typecheck the extensions against an API no agent here
 * ever meets. pi has renamed these packages once already — `@mariozechner/*`
 * became `@earendil-works/*`, `@sinclair/typebox` became bare `typebox` — and
 * a pin is a promise to notice the next rename by hand.
 *
 * So the host is the target. `piReleaseDir()` finds it the way pi's own
 * launcher does, `harnessProject()` maps the specifiers onto it, and tsc runs
 * against whatever that machine has. No pin to bump, nothing to install, and
 * a rename shows up as a resolution error the moment it lands.
 *
 * A missing host is a SKIPPED check, not a passed one, and `CRUST_STRICT`
 * turns that skip into a failure for somewhere that wants it to be one.
 *
 * It is deliberately NOT keyed on `CI`. Every GitHub Actions step sets
 * `CI=true` whether or not the workflow asks for it, so keying on it makes
 * strictness ambient rather than chosen: a runner with no pi — which is
 * every runner, since installing one is not worth it for this — fails the
 * build with no way to say "that gap is accepted" short of setting `CI` to
 * false and lying about where it is running. Opt in instead.
 *
 * Exit codes: 0 checked clean, or no host found and `CRUST_STRICT` unset
 * (and said so), 1 type errors or a missing host under `CRUST_STRICT`.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { piReleaseDir } from '../packages/crust/src/domains/agents/src/data/pi-host'
import { harnessProject } from '../packages/crust/src/domains/agents/src/use-cases/harness-project'

const runtimeDir = resolve(
  dirname(new URL(import.meta.url).pathname),
  '..',
  'packages',
  'crust',
)

/**
 * Written beside `packages/crust/tsconfig.json`, because the options it inherits —
 * `types: ["bun"]` among them — resolve relative to the file that declares
 * them. Named so a stray copy is obviously not a file anybody wrote, and
 * removed in a `finally` either way.
 */
const GENERATED = join(runtimeDir, 'tsconfig.harness.generated.json')

const say = (line: string): void => {
  process.stdout.write(`${line}\n`)
}

/** Is a skipped check allowed to pass here? Only where nobody asked. */
const strict = (): boolean => {
  const flag = process.env.CRUST_STRICT ?? ''
  return flag !== '' && flag !== '0' && flag.toLowerCase() !== 'false'
}

const main = (): number => {
  const release = piReleaseDir()
  if (release === undefined) {
    say(
      'typecheck-harness: no managed pi install found, so packages/crust/src/extensions ' +
        'was NOT checked. Set PI_PATH, or put pi on PATH, to check it.',
    )
    if (strict()) {
      say(
        'typecheck-harness: CRUST_STRICT is set, and a check that did not ' +
          'run does not pass. Install pi here, or unset CRUST_STRICT to ' +
          'accept the gap deliberately.',
      )
      return 1
    }
    return 0
  }

  say(
    `typecheck-harness: checking packages/crust/src/extensions against ${release}`,
  )
  writeFileSync(
    GENERATED,
    `${JSON.stringify(harnessProject(join(release, 'node_modules')), undefined, 2)}\n`,
  )
  try {
    const completed = spawnSync(
      'bun',
      ['x', 'tsc', '-p', GENERATED, '--noEmit'],
      { cwd: runtimeDir, stdio: 'inherit' },
    )
    return completed.status ?? 1
  } finally {
    if (existsSync(GENERATED)) {
      rmSync(GENERATED)
    }
  }
}

if (import.meta.main) {
  process.exit(main())
}
