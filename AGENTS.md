# Working on pi-crust

This file governs how work is done in this repository. Machine-specific facts — where this clone lives, how it is wired into an agent harness — belong in `AGENTS.local.md`, which is gitignored. `CLAUDE.md` is a one-line pointer at this file, so Claude Code and pi read the same source.

## Engineering stance

Code is organized by **Screaming Architecture (DDD)**: directory and file names say what the code is about, not which technical layer it belongs to. `packages/crust/src/domains/` groups code by business capability, each domain's `src/` holding whichever of `data/`, `use-cases/` and `typedefs/` it needs, with `packages/crust/src/lib/` for the handful of packages used across domains; `packages/visualizer/src/` splits into `domains/`, `pages/`, `layouts/` and `lib/`. The frontend additionally uses **Atomic Design**. `packages/core/` is the private `@polyn/pi-crust-core` package both products import by name.

TypeScript here is functional: purity, immutability, composition, settlements rather than thrown errors, and dependency-first currying. SOLID still applies — Single Responsibility and Open/Closed most of all.

None of that is restated here, because it is written down in records that are read before the code is written.

## Read before you write

These records are authoritative. Do not infer a convention this repository has already decided, and do not derive one from the file you happen to be editing.

Two trees hold records, and they are not interchangeable:

- `.claude/skills/adr/` — portable conventions that would hold in any repository doing this kind of work. They name technologies, never projects, paths, counts or line numbers, so another repository can copy the tree and delete the nests it does not use.
- `adr/` — decisions about pi-crust itself, which may name its own files.

Read the listed record **before** producing code, prose or a plan for the matching task:

| When the task involves                                                                                                          | Read first                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Authoring or changing any `.ts` / `.tsx`                                                                                        | `.claude/skills/adr/typescript/README.md`, then its trigger table          |
| Backend layering — `data/`, `use-cases/`, `typedefs/`                                                                           | `.claude/skills/adr/project-organization/backend-domains-design-brief.md`  |
| Frontend layering — components, pages, domain boundaries                                                                        | `.claude/skills/adr/project-organization/frontend-domains-design-brief.md` |
| Deciding *where* code belongs, splitting a module, or naming a new domain                                                       | `.claude/skills/adr/project-organization/1-domains-and-atomic-design.md`   |
| Adding a file or directory to a package, or placing a command definition or shared command-line behavior                        | `adr/workspace-layout/organize-products-as-workspace-packages.md`          |
| Adding a `crust` command named after a Lifecycle or an Activity                                                                 | `adr/runtime-layout/name-commands-after-four-shipped-lifecycles.md`        |
| What the npm package contains, how it is built and checked, and how a release publishes it                                      | `adr/runtime-layout/publish-the-built-package-on-release.md`               |
| Repository-wide principles — KISS, single responsibility, avoiding redundancy                                                   | `.claude/skills/adr/conventions/conventions.md`                            |
| Formatting a markdown document — wrapping, headings, lists, fences, tables                                                      | `.claude/skills/adr/conventions/format-markdown.md`                        |
| Prose carrying a finding, decision or recommendation — records, PR and issue text, review replies, commit bodies, code comments | `.claude/skills/adr/conventions/write-from-evidence.md`                    |
| CSS, styling, theme bridges, or responsive layout                                                                               | `.claude/skills/adr/css/README.md`                                         |
| SQL, schema, or query documentation                                                                                             | `.claude/skills/adr/sql/README.md`                                         |
| Writing a commit message                                                                                                        | `.claude/skills/adr/git/use-conventional-commits.md`                       |
| Deciding when a repository's tasks run, or where a task failure goes                                                            | `adr/deterministic-verification/run-repository-tasks-at-moments.md`        |
| Changing how a run goes back — a retry, a return, a revise round — what it spends, or how going back is recorded or shown       | `adr/going-back/charge-every-execution-to-one-attempt-budget.md`           |
| Deciding what a run imports from an issue, document or earlier run named with `--import`                                        | `adr/activity-handoff/import-referenced-work.md`                           |
| Deciding what an Activity is handed from the Activities before it — supersede vs annotate, single input vs whole history        | `adr/activity-handoff/envelope-succession.md`                              |
| Deciding what a judging Activity is told to judge — its file list, where it reads the change, the run's start state             | `adr/activity-handoff/review-the-whole-run.md`                             |
| Assigning a model or a thinking level to an Activity, or questioning one already assigned                                       | `adr/choosing-models/choosing-the-right-model-for-an-activity.md`          |

The briefs are scope-specific rather than abridged — read the one for the side of the stack you are on. `1-domains-and-atomic-design.md` is the shared rationale behind both; reach for it when deciding structure, not when following it.

## Skills carry the verification

A record says what is expected. A skill reads the record for you, names files that are verified to conform, and runs a **blocking** check that proves you met it. Load the skill rather than working from memory of the record.

| When the task involves                                                                             | Load                                                                                                          |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Writing or editing **any** `.md` — records, specs, READMEs, skills, handoff documents, this file   | `.claude/skills/markdown-authoring/`                                                                          |
| Authoring `.ts` / `.tsx` that is not a test                                                        | `.claude/skills/ts-functional-conventions/`                                                                   |
| Reviewing a change, a diff, or a pull request — any layer                                          | `.claude/skills/ts-code-review/`                                                                              |
| Anything to do with tests, writing or reviewing                                                    | `.claude/skills/ts-test-conventions/`                                                                         |
| Recording a decision, or editing anything under `adr/`                                             | `.claude/skills/adr-authoring/`                                                                               |
| Writing or revising anything in `specs/`                                                           | `.claude/skills/spec-authoring/`                                                                              |
| Writing or optimizing an Activity prompt in `packages/crust/src/prompts/`                          | `.claude/skills/prompt-authoring/`                                                                            |
| Planning or scoping work that spans more than one file or commit                                   | `.claude/skills/planning-work/`                                                                               |
| A failing test, a bug, or a result that surprised you                                              | `.claude/skills/systematic-debugging/`                                                                        |
| Evaluating a dependency, tool, or external project                                                 | `.claude/skills/technical-research/`                                                                          |
| Creating or repairing a skill                                                                      | `.claude/skills/skill-authoring/`                                                                             |
| Drawing a tree, decision tree, workflow, walkthrough, swimlane, relationship diagram or data model | `.claude/skills/ascii-diagrams/`                                                                              |
| Capturing, updating, handing off, or discovering context in `.context/project-state/`              | `.claude/skills/project-state/`                                                                               |
| Readying a branch for a pull request, or asking whether it is ready                                | `.claude/skills/pr-check/`                                                                                    |
| Addressing comments or review feedback on a pull request                                           | `.claude/skills/respond-to-pr-comments/`                                                                      |
| Announcing a long task's outcome aloud                                                             | `.claude/skills/spoken-summary/`                                                                              |
| Turning what a session established into a prompt for the gh-issue or ship lifecycle                | `packages/skills/skills/pi-crust/SKILL.md`, which routes to `cookbooks/prepare-the-request-from-a-session.md` |

The first row is the one most often skipped, and it is the one with the widest reach. Every Activity of a run writes markdown — a handoff document, a plan, a diagnosis, an issue body — and markdown an agent improvised is markdown somebody re-formats later. A `.md` file is in scope whether it lands in the repository, in `{handoff}`, or in a GitHub text box.

There is one review skill rather than one per layer, because which records apply is decided by the paths a change touches, which is mechanical. "fp review", "be review" and "fe review" all resolve to `ts-code-review`.

Do not report work complete without running the check the relevant skill names. A convention that is only ever read is a convention that is only sometimes followed, which is the failure these skills exist to close.

## Existing code is not precedent

Records and skills outrank the code around them. Matching the file you are editing is not a defence.

- Do not infer a convention by imitating a neighbouring file. Read the record.
- Where a file conflicts with a record, the record governs the code you are adding.
- Do not bulk-rewrite working code to comply. Migrate what you are already touching for another reason.
- If you notice a conflict you are not fixing, say so rather than propagating it silently.

## One clone, one runner

There is exactly one clone of pi-crust per machine, and work is edited there. The linked `crust` command and the Pi skill run from a separate worktree of that clone, the runner, set up as [CONTRIBUTING.md](CONTRIBUTING.md#running-your-clone-as-crust) describes. Edit in the clone, never in the runner. A second clone merges against the first with no remote involved, and the loser is whichever one you forgot about.

Before the first edit of a task, confirm where you are with `git rev-parse --show-toplevel`. Two trees with identical filenames is the shape of an edit that looks successful and lands nowhere.

## Editing while runs are in flight

The linked `crust` executes the runner's working source directly, so an edit in the clone does not reach a run. Once the runner is advanced to include it, an edit to `packages/crust/src/`, including `packages/crust/src/prompts/`, affects every process started from the runner, including the next Activity of a run still in flight. The developer advances the runner, with `git pull --ff-only origin latest` in it, when no run is in flight. Repository setup is documented in [Install](docs/install.md).

A process already running keeps the modules it imported at startup. Re-run it to exercise a runtime fix; the run that wrote the fix still uses its earlier imports.

Two more things reach a live run through the runner:

- `packages/visualizer/` — the `observe` recipe runs the web app out of the runner, so advancing the runner restarts the dev server and the API underneath a UI somebody is watching.
- Running `bun link` from the clone's `packages/crust`, or any tree's other than the runner's, repoints the `crust` on the PATH, so every `crust` command started afterwards in every repository on the machine runs that tree's runtime.

To run the clone's edits before they reach the runner, set `CRUST_HOME` to the clone's CLI package directory when invoking `crust`:

```sh
CRUST_HOME=<clone>/packages/crust crust <command>
```

`CRUST_HOME` names the CLI package directory, not the checkout root. Give an absolute path: a relative one resolves from the directory `crust` starts in. A worktree of an ordinary target repository uses the installed `crust` without additional setup.

## Never destroy a user's data

`~/.pi-crust/data/` holds the trace database and session directories by default. Setting `data_dir` to `{primary_worktree}/.pi-crust/data` stores run data in the repository's main clone; add `.pi-crust/data/` to that repository's `.gitignore` when using this setting. Neither location may be deleted by installation or update. Run data is worth more than any config file, because it cannot be regenerated.

`install.ts` copies `packages/crust/templates/project/pi-crust.toml` when the repository configuration is absent and removes the obsolete runtime paths explicitly named in its `ORPHANED` list. Preserve run data during installation and updates:

- `.env.pi-crust.example` is template-owned: `crust init` and `crust update` replace it when its bytes differ from the shipped template. It lists user-settable variables to copy into `.env` or `.env.local`; `crust` never loads the example.
- An update may replace anything the template owns. It may not remove anything outside `ORPHANED`, and a path that can hold run data never belongs on that list.
- `pi-crust.toml` belongs to the repository, not the template. The installer never replaces an existing one, even with `--refresh` or its deprecated alias `--force`; legacy configuration and prompt directories are left untouched.
- Installation changes nothing at the machine level; only `crust init` sets it up, and `crust update` repeats repository setup only. When the machine configuration location is absent, init asks for the machine directory (default `$HOME/.pi-crust`) and whether to copy the CLI package's `templates/machine/config/` (default yes). A named `CRUST_MACHINE_CONFIG` skips the directory question. Declining examples creates an empty configuration directory. `--yes` takes defaults without input; without a terminal, first setup requires it or `CRUST_SKIP_MACHINE_CONFIG=true`. The skip setting accepts `true`/`1`, `false`/`0`, any letter case and one matching quote pair; blank is unset and other values stop init before writes. A non-default directory requires `CRUST_MACHINE_CONFIG=<directory>/config` and `CRUST_DATA_DIR=<directory>/data` in the invoking environment or `.env` or `.env.local` from then on; setup prints absolute values. Examples are inert until copied to an active name. Setup never adds to, replaces or removes anything in an existing machine configuration directory. Users whose directory already existed copy an example by hand from `<pi-crust>/templates/machine/config/`; the CLI package directory `<pi-crust>` is `packages/crust` in a checkout and `$(npm root -g)/@polyn/pi-crust` for a global npm install.
- The trace database is migrated in place only additively. Opening it applies `MIGRATIONS` in `packages/core/src/trace-schema/src/trace-schema.ts`, which adds missing columns, and drops a superseded index; neither removes a row. A migration that would drop or rewrite data is a separate, explicitly invoked verb that reads the old database and writes a new one, keeping the old. It is never a step inside something people run routinely.

## Verification

An agent proves its own change with scoped commands and nothing wider. The full gate — lint over every root, typecheck, coverage across the whole repository, the visualizer build and the install check — runs after the agent, so running it yourself spends minutes to learn what the gate will report anyway. That holds in both places an agent works here:

- **Inside a pi-crust run.** After an Activity changes files, the run executes the `change` tasks under `[tasks.*]` in `pi-crust.toml` whose `match` selects those files, and reports a task failure back to the Activity that changed them. At delivery it runs the `deliver` tasks, which take the repository-wide pass
- **In an interactive session.** CI runs `mise run check` on every push to `latest` and every pull request against it (`.github/workflows/check.yml`), and `pr-check` runs its own repository-wide pass before a pull request is opened

### What an agent runs

| To show that                                              | Run                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------- |
| The tests you wrote or changed pass                       | The scoped test command below                                          |
| The TypeScript you changed lints clean                    | `bunx biome check <changed paths>`                                     |
| Markdown, a record, a spec, a skill or a diagram conforms | The skill's blocking script, listed under Checks the gate does not run |

Nothing else:

- Do not typecheck. `mise run typecheck`, its four parts and a bare `tsc` belong to the gate
- Do not run `mise run check`, `mise run lint`, `mise run build`, `mise run check:install` or any `mise run test*` task. The exceptions are a developer asking for a full regression and readying a branch through `pr-check`
- Do not report a claim you did not run as passed. Name what you left to the gate — typecheck, repository-wide lint, repository-wide coverage — so a reader can tell a settled claim from a deferred one

Run every command from the repository root. Nothing here needs a `cd`: a `cd` into a package picks up that directory's `bunfig.toml` and `tsconfig.json` instead of the repository's, so a check run that way is not the check the gate runs.

### The scoped test command

```sh
RUN_INTEGRATION_TESTS=<true|false> CLAUDECODE=1 bunx bunt {{changed-files}} --paired | bunx buntap --agent --no-color
```

- `{{changed-files}}` is the `.ts` and `.tsx` files you changed, source and test alike, each a path from the repository root. A source file selects its test family — `x.test.ts` and every `x.<variant>.test.ts` beside it — and naming one test file selects its whole family. Pass files, not directories: a directory runs every test beneath it and does not report which sources beneath it have no tests
- Pass no other kind of file. An argument that selects no tests is listed as having matched none, and a run in which nothing was selected exits `1`
- `RUN_INTEGRATION_TESTS=true` when a source you changed is tested by integration tests — browser-driven, git-repository or process-spawning tests guarded by the integration switch. Otherwise `false`. Without it those tests skip and their source reports a coverage gap. At the pre-S3 baseline (`a3f152f`), the verify command family exited `3` at 33.08% lines with `false`, and `0` with `true`
- Do not add `--coverage`. `--paired` runs each family in one process and measures each source against only its own family, so a source whose family was not in the run never affects the result
- Do not run bare `bun test`. Without `CLAUDECODE=1` it floods the context with per-test `(pass)` lines — at the pre-S3 baseline (`a3f152f`), `bun test runtime` printed 1344 lines where `CLAUDECODE=1 bun test runtime` printed 14 — and with `--coverage` it fails silently, as described under How the gate works
- Call `bunt` and `buntap` through `bunx`, which resolves them from `node_modules/.bin`. Typed bare, they do not resolve: neither is on `PATH`, and a shell that reaches `bunt` through a version manager's shim is reaching a different installation, or none

The exit code says what went red: `1` is a failing test, `3` is a paired source below the coverage threshold, and `4` is a source you named that has no tests. All three are failures. A `3` means the source's own family leaves it below the threshold, whatever tests elsewhere also exercise it. A `4` lists each untested source by name, and `--pass-with-no-tests` does not excuse it; a source listed in `bunfig.toml`'s `coveragePathIgnorePatterns` is exempt. A pipeline reports the last command's status, so what reaches you is `buntap`'s verdict rather than bun's own exit code.

A test that drives the CLI reporter — directly through `createConsole`, or through `createRun`/`startSession`, which wire it — keeps printing for real and captures the bytes with `@polyn/pi-crust-core/testing`. Stubbing the reporter instead would stop proving that a printed line and its traced twin cannot drift, which is the whole claim `report-to-console.ts` makes about itself.

A file in `bunfig.toml`'s `coveragePathIgnorePatterns` is not a gap in the test suite; it is a claim about what the file IS, not about the state of its tests. The list holds three kinds of entry. A source module is listed only when it performs process-boundary I/O — a spawn, a raw-mode TTY, a real network call — and holds no decision logic of its own, with a comment on the line above stating what no `bun test` process can execute, and a matching comment at the top of the excluded file naming what was moved out of it so the remainder could be covered. A browser-driven test file is listed because its assertions cannot run when Chromium is unavailable. A package entry file is listed when it only re-exports names and declares types: it holds no logic for a test to exercise, the modules it re-exports carry the tests, a comment on the line above its entry says so, and a matching comment at the top of the file says logic belongs in those modules. A module is never excluded merely because covering it is difficult, slow, or unfinished — difficulty is a reason to write the test, not to exclude the file — and the threshold itself never moves to make a gate pass, because that would trade a list of named exclusions for one invisible gap.

### Checks the gate does not run

The gate covers source. It runs no markdown, record, skill, spec or project-state check, so those claims are settled by the skills' own blocking scripts and by nothing else. These are an agent's to run on what it changed:

| Claim                             | What proves it                                                               |
| --------------------------------- | ---------------------------------------------------------------------------- |
| Markdown conforms                 | `.claude/skills/markdown-authoring/scripts/check-markdown.sh`                |
| A record conforms                 | `.claude/skills/adr-authoring/scripts/check-adr.sh`                          |
| A spec conforms                   | `.claude/skills/spec-authoring/scripts/check-spec.sh`                        |
| A skill conforms                  | `.claude/skills/skill-authoring/scripts/check-skill.sh`                      |
| Tests conform                     | `.claude/skills/ts-test-conventions/scripts/check-test-conventions.sh`       |
| Parameters are immutable          | `.claude/skills/ts-functional-conventions/scripts/check-immutable-params.ts` |
| An exported diagram conforms      | `.claude/skills/ascii-diagrams/scripts/check-ascii-diagram.ts`               |
| A project-state artifact conforms | `.claude/skills/project-state/scripts/check-project-state.sh`                |
| A branch is ready for review      | `.claude/skills/pr-check/scripts/check-pr.sh`                                |

A rule that reports nothing may be disabled rather than satisfied. Zero means nothing until a deliberate violation has been seen to fire.

### How the gate works

This subsection is background for whoever changes the gate or reads its output. None of it is a command for an agent to run.

Every check is a task in `mise.toml`. `mise run check` is the whole gate, in increasing order of cost, stopping at the first failure: `lint`, `typecheck`, `test:agent`, `build` and `check:install`. It is one task rather than one for a developer and one for a pipeline, because two gates are how the thing CI runs and the thing a developer runs stop being the same check. What differs between a laptop and a runner is handled inside the individual checks and said out loud: `typecheck:harness` needs a pi install, finds none on a runner, and prints that it did NOT check `extensions/` rather than implying it did.

That gap is accepted rather than hidden. Installing pi on a runner is not worth it for one directory, so CI builds carry the skip and the log says so on every run. `CRUST_STRICT=1` turns the skip into a failure for anywhere that wants it to be one. It is deliberately not keyed on `CI`: every GitHub Actions step sets `CI=true` whether the workflow asks or not, so keying on it would make strictness ambient rather than chosen, and the only way to accept the gap would be to claim not to be running in CI.

`mise run typecheck` is four checks in sequence: `typecheck:core`, `typecheck:runtime`, `typecheck:harness`, and `typecheck:visualizer`. `packages/crust/tsconfig.json` excludes `src/extensions/`, so the second does not check it. The third does, against the pi installed on this machine — those extensions import `@earendil-works/*` and `typebox` from the host rather than from this repository, and pinning a copy would check them against a version no agent here runs. With no pi installed it says so and exits 0, which is a skipped check, not a passed one — and under `CRUST_STRICT` it exits 1 instead, for anywhere that would rather fail than carry the gap.

`check:install` runs setup with `--yes` and a blank skip setting in a throwaway directory and verifies the exact two-file fresh-install set, byte identity with the repository and environment example templates, agreement between the example's variables and the reference's user-settable table, machine examples placed in the scratch home, an empty parsed TOML document, commented task examples with triggers and skip lists, and a successful catalogue listing over the real package defaults. It runs the installer with `HOME` set to a scratch directory. It needs no Git or network and removes its scratch directories. It does not inspect or rewrite an existing repository's configuration. `mise run check:install` runs that check without the rest of the gate.

A runner also needs `bunx playwright install --with-deps chromium`, run from `packages/visualizer`, or the browser-driven visualizer tests skip and the suite is green having not run them. Run from the root, `bunx` resolves the latest playwright rather than the version `packages/visualizer` pins, downloads a Chromium revision the pinned version never looks for, and every browser test still skips.

`packages/visualizer`'s suite includes browser-driven tests — the `*.layout.test.ts` files and `ThemePicker.interaction.test.ts` — that spin up real Chromium through Playwright to measure actual rendered geometry, because `happy-dom` has no layout engine and cannot see overflow clipping. Chromium is a ~99MB download and is not vendored, so on a machine without it those tests print a warning and skip rather than failing the suite — a skipped check, not a passed one. Running `bunx playwright install chromium` from `packages/visualizer` makes them run for real.

The test tasks run [`bunt`](https://github.com/losandes/buntap) — a bun-test runner that speaks a reporting protocol — and pipe it through `buntap`, which renders that protocol and applies the coverage gate. Both ship in the `buntap` devDependency and are called through `bunx` by every task.

**Unpaired coverage is only meaningful over the whole repository.** `--coverage` without `--paired` measures every file a run loads, including files imported from outside the scope whose own tests were not in it — so a scoped run reports those as uncovered and is lying. at the pre-S3 baseline (`a3f152f`), `bun test runtime --coverage` reported `packages/core/src/typedefs/src/settlement.ts` at 71.43% functions, which looks like a gap and is not: that module was imported by the CLI source and tested by `packages/core/src/typedefs/src/settlement.test.ts`, which a `runtime` scope never ran. Measured whole at that baseline, the same file was at 100%.

The gate settles repository-wide coverage with `mise run test:agent`. It names every root — `packages tools` — and that list is load-bearing in both directions. `packages` includes each product and shared package; the skills package currently holds no file the source checks process. A new top-level directory that is not added to it gets its tests skipped while its source is still measured by whatever imports it, which is exactly how `settlement.ts` spent a day appearing to be 80% covered after it moved to `lib/`.

`buntap` is what makes the coverage verdict legible, because **`bun test --coverage` fails silently**. `bunfig.toml` sets `coverageThreshold`, bun applies it PER FILE, and a file below it makes bun exit non-zero having printed no message at all — at the pre-S3 baseline (`a3f152f`), a scoped `bun test runtime --coverage` exited 1 with no `error:` line, nothing but the ordinary coverage table and `0 fail`. Read straight, a run that failed its gate looks exactly like a run that passed. `buntap` reads the same threshold and says so (this historical baseline example maps paths to their current locations):

```text
COVERAGE FAIL 2 files below the minimum (functions 90.00%, lines 90.00%)
  packages/visualizer/server/db.ts functions 62.96%, lines 66.03%
  packages/visualizer/server/writes.ts functions 38.46%, lines 40.91%
```

Because coverage is judged per file, a package whose total is 96% still fails on one 40% file.

Lint is `biome.json` at the root, with the convention plugins in `.biome/`. `mise run lint` is `biome check` over `packages` and `tools`, the same roots the test tasks name. `packages/crust/templates` holds TOML and the environment example, none of which Biome processes. mise appends anything after `--` to the command, so `mise run lint -- --max-diagnostics=500` raises the cap when it truncates the report, and `mise run lint -- --fix` applies Biome's fixes.

Resolve diagnostics introduced by the change before reporting it complete.

Repository-wide lint is settled by the gate's `mise run lint` with no path argument. An agent's scoped `bunx biome check <changed paths>` settles only the paths it names and is reported that way, and narrowing `includes` to make a job pass is ruled out by `.biome/README.md`. Read the exit code rather than counting lines — Biome prints a diagnostic header in several shapes, including `path format` with no line or column and `path:line:column <rule>  FIXABLE` with doubled spaces, and every pattern written to count them has missed one of those at least once.

## Where a correction belongs

A correction that lands only in the conversation is a correction that expires with it. Route it:

| The correction is                                                  | It goes                                                    |
| ------------------------------------------------------------------ | ---------------------------------------------------------- |
| A rule that should hold in any repository doing this kind of work  | A record under `.claude/skills/adr/`, via `adr-authoring`  |
| A decision about pi-crust itself — its engine, its stamp, its data | A record under `adr/`                                      |
| A fact about how work is done in this repository                   | This file                                                  |
| A routing problem — the right document existed and was not read    | The trigger tables above                                   |
| A rule a checker should have caught                                | The skill that owns the checker                            |
| Personal style or workflow preference                              | The developer's own agent configuration, outside this repo |

## Contributing

Branching, commit messages, and pull requests are in [CONTRIBUTING.md](CONTRIBUTING.md). They apply to the maintainer too.
