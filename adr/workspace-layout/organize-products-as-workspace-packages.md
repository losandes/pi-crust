---
Context: Workspace layout
---

# Organize products as workspace packages

## Status

accepted

S3 moved the CLI, visualizer, templates and configuration reference to the package paths below. S11 created the root `docs/` row's directory, removed the root skill, cookbooks and references, and made `packages/skills` a workspace member.

Supersedes the placement and package-root clauses in [Run command definitions in one process](../runtime-layout/define-each-command-as-one-definition-and-run-it-in-process.md). Its execution contract is retained as described below. Earlier superseded runtime-layout records remain historical; their paths are not migration instructions.

## Decision

### Package boundaries

**D11 — Give each product a workspace package.** Make the repository root a private workspace with shared development tooling, not the CLI or skill package. Each package owns its manifest, relevant compiler configuration, tests and build inputs. Tests stay beside the code they verify. Preserve capability-owned backend domains and the frontend's domain and Atomic Design boundaries inside the packages.

| Target path                         | Responsibility                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `packages/crust/`                   | Published `@polyn/pi-crust`: CLI, engine and runtime assets                                                         |
| `packages/crust/src/`               | `cli.ts`, `commands/`, `domains/`, domain-shared `lib/`, `testing/`, `prompts/`, `config/` and in-run `extensions/` |
| `packages/crust/templates/`         | Repository and machine setup templates                                                                              |
| `packages/crust/docs/config.md`     | Configuration reference shipped with the CLI                                                                        |
| `packages/crust/build/`             | CLI-specific bundling, archive and installation checks                                                              |
| `packages/core/`                    | Private `@polyn/pi-crust-core`: shared capabilities and contracts, consumed through declared public exports         |
| `packages/skills/`                  | Independently published `@polyn/pi-crust-skills`; portable skill and optional host adapters                         |
| `packages/visualizer/`              | Private visualizer package, including its API server and frontend build                                             |
| `tools/`                            | Repository-wide tooling, including release coordination and cross-package checks                                    |
| `docs/`                             | User and contributor documentation and images that do not belong inside a shipped skill                             |
| `adr/`, `specs/`, `.claude/skills/` | Project decisions, executable specifications and contributor skills, respectively                                   |

Runtime setup and observation capabilities belong in the owning domains under `packages/crust/src/domains/`, not in repository tooling. Command definitions compose those capabilities. Build-time code that specifically produces or verifies the CLI archive belongs under `packages/crust/build/`; tooling coordinating products belongs under `tools/`.

**D12 — Make shared code an explicit private package.** Move today's root `lib/` capabilities into `core`, along with the trace read model and test fixtures genuinely shared by the runtime and visualizer. Give test-only exports a distinct entry point so production exports do not load fixtures. Neither product imports the other's internal files. `core` must not depend on `crust`, `visualizer` or `skills`, and must not become a destination for code with only one product owner. It is bundled into consumers, not separately published.

**D15 — Separate user skills from contributor skills.** The distributed skill lives in `packages/skills/skills/pi-crust/`; repository authoring and review skills remain under `.claude/skills/`. Do not automatically install both copies of the user skill into a contributor's session. Use an explicit local package load while developing it, and remove the previous user-installed copy at switchover.

**D16 — Put the visualizer under `packages/` too.** `packages/visualizer/` retains its own manifest, compiler configuration and Vite build. Its API and frontend outputs are included in the CLI distribution. There is no separate `apps/` hierarchy. Package placement does not distinguish libraries, published tools, bundled UIs or future deployed services; their manifests and build or deployment tasks express those differences.

**D17 — Do not import from deployables.** A future deployed Slack app also belongs under `packages/`. It may consume shared public APIs or invoke `crust`; no other product imports from it. Its deployment definitions and runtime configuration schema belong with it, but secret values do not belong in source control. Enforce this import boundary when a deployable is introduced; S0 adds no Slack app or speculative lint rule.

### Preserve the command execution contract

A command remains one definition at `packages/crust/src/commands/<name>/index.ts`, with arguments, help and dispatch derived from the sole registry at `packages/crust/src/commands/index.ts`. Shared command-line behavior stays under `commands/_args/`, `commands/_data/` and `commands/_use-cases/`; domain logic never imports command-line code. Retain the in-process dispatch, typed ports, parser, process-exit ownership, Git-root working directory, environment-file precedence, invocation recording, resumption semantics and host-extension policy of [Run command definitions in one process](../runtime-layout/define-each-command-as-one-definition-and-run-it-in-process.md). That record's unchanged execution requirements are incorporated here; only its source placement, package-root discovery and contributor-link locations are replaced.

The CLI package owns its TypeScript `bin` entry at `src/cli.ts`. Contributors link `packages/crust`, not the workspace root. `CRUST_HOME` names the CLI package directory, including `packages/crust` within a checkout, not the checkout root. The CLI resolves its assets relative to that package root. Missing or mismatched entry points are refused rather than falling back to the old layout. Preserve argument boundaries, starting-directory forwarding and recursion protection when handing off to another home.

The source package is identified by its package manifest and `src/config/crust.config.toml`; the built package uses the same package identity and `runtime/config/crust.config.toml`. The installed command remains Node-executed `runtime/cli.js`, while linked source remains Bun-executed `src/cli.ts`. Source and distribution need not have identical internal paths. The [publication decision](../runtime-layout/publish-the-built-package-on-release.md) governs archive contents and releases. The [named-Lifecycle decision](../runtime-layout/name-commands-after-four-shipped-lifecycles.md) still governs which Lifecycles receive dedicated CLI commands; its old source paths map beneath `packages/crust/src/`.

### Migration boundary

Breaking source-path changes are allowed. Do not add aliases or compatibility shims for the old root layout. Update import paths, compiler projects, build inputs, prompts, documentation, instruction routing, coverage exclusions, CI and task selectors with each implementation stage. The final test and lint roots are `packages` and `tools`; no package may disappear from verification because a previous root list was left behind. Repository checks continue to run from the workspace root.

This permission covers source and contributor setup, not deletion or rewriting of run data, machine configuration or existing repository configuration. Those protections remain unchanged. Land the source move when no runs are using the linked checkout, then relink the CLI package for each developer.

## Context

The root manifest previously owned the CLI executable, while the root `SKILL.md` made the checkout itself a skill. Runtime commands import installation and observation code from `scripts/`, mixing production capabilities with build tooling. The visualizer also imports runtime internals and shared root `lib/` code. These ownership boundaries motivated the workspace rather than a new repository.

Keeping the skill in the same repository lets a CLI change and the guidance teaching it be reviewed and checked together. Publication remains separate: installing the CLI must not require an agent addon, and installing an addon must not silently choose another CLI executable.

Keeping the runtime at the root while putting only the skill under `packages/` would retain the root's conflicting product and workspace responsibilities. Keeping a separate `apps/` hierarchy would classify the visualizer by delivery mechanism rather than ownership. A future deployed Slack app does not change that choice: deployment tasks can select its own package path.

## Consequences

The restructure changes many paths but not run orchestration. Private workspace dependencies need declared exports and must be bundled or copied into the checked archives; a published artifact cannot rely on unpublished workspace links. Core extraction must avoid circular dependencies and leave product-specific behavior in its owner.

S1 separates runtime capabilities from repository tools, S2 extracts shared code, and S3 performs the workspace move. S5 may author the new skill package in parallel as new files only. S11 removed the old user skill and documentation locations and connected the new package once the CLI discovery commands and workspace layout were available. S1, S2, S3, S5 and S11 are delivered; the remaining stages retain their rollout boundaries.

S3 removed the former source locations and updated the instructions that refer to them. S11 removed the root skill and its cookbooks, and moved the remaining references, the runtime-extension guidance and the images to `docs/`. Reconsider package boundaries if a consumer needs independent deployment or release of a presently private capability; deployment alone does not justify reintroducing an `apps/` directory.
