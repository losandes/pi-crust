---
Context: Runtime layout
---

# Name commands after selected shipped Lifecycles

## Status

accepted

Command naming and validation remain accepted. Source placement is superseded by [Organize products as workspace packages](../workspace-layout/organize-products-as-workspace-packages.md): the `runtime/` paths below describe the pre-move tree and map beneath `packages/crust/src/` in the target. S0 records that target without moving commands or changing the pinned set.

## Decision

The shipped Lifecycles `gh-issue`, `ship`, `ship-plan` and `ship-outcome` each have a command of the same name. Each is one definition in the command registry, under `runtime/commands/<name>/index.ts`, that names its Lifecycle and shares run orchestration. A definition carries a Lifecycle name, never a Stage list; `run` resolves the Stages from configuration.

The shared parser and command-specific schemas refuse a missing prompt, a different `--lifecycle` and any `--activities` before running the handler. The handler supplies its pinned Lifecycle to the shared run orchestration. Repeating the command's own Lifecycle is accepted. Every option accepted by `crust run` alongside `--lifecycle` remains available.

No other command is named after a Lifecycle or an Activity. The naming guard in `runtime/commands/index.test.ts` enforces both the exact set of pinned commands and the restriction on every other command, and verifies that each pinned Lifecycle is shipped and matches its command name.

## Context

The command list once held a recipe per Activity and per Lifecycle. It drifted from configuration, so those recipes were removed and a test forbade their names. That rule was never a decision record. The request for `crust ship '<request>'` reverses it only for the names above, while keeping configuration as the source of their Stages.

A fixed `--lifecycle` argument alone was rejected because the run parser keeps the last repeated value: a typed `--lifecycle bugfix` would override a leading selection. It would also print usage asking for a Lifecycle when the command already selected one. Command-specific schemas use the common parser and generated usage rather than maintaining another flag scanner.

A new flag carrying the command name into `run` was rejected because it would persist into continuation commands as another public spelling. A separate executable per command remains unnecessary: definitions share run orchestration inside the dispatcher bundle, and invocation records carry command names directly.

A command per configured Lifecycle was rejected because the command table is static, package programs and checks derive from it, and discovery also runs outside a repository where repository configuration is not read. The request names only the selected shipped Lifecycles.

## Consequences

A run started through these commands records its own command name. Reports therefore print `crust <name> ...` as its continuation, and resume starts that command through the dispatcher without a program-path mapping. The short form and long form use the same downstream execution and resumption logic.

A repository that redefines a named Lifecycle gets its own Stages. A configuration that removes it gets `unknown lifecycle` from the command. Renaming or removing a selected shipped Lifecycle fails the guard test until the command definition and the expected pinned set are updated together.

`gh-issue` is both a command and an Activity name. The command runs the Lifecycle, including its preceding Activities, not just the Activity with that name. Other Lifecycles and individual Activities remain reachable through `crust run`.
