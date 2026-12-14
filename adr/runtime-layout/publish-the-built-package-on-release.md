---
Context: Runtime layout
---

# Publish the built package on release

## Status

accepted

S3 relocated the CLI and visualizer; the release now versions `packages/crust/package.json`. S9 delivered independent skills publication: a `skills-v<version>` release versions, checks and publishes `packages/skills/`. Existing Node archive, installation-safety and release-verification requirements remain in force.

## Decision

**D1 — Publish the built directory with its own manifest.** Publish pi-crust publicly as `@polyn/pi-crust`, built from `packages/crust/`, with Node executing the built `crust` command. Preserve that package's `src/cli.ts` TypeScript entry and the contributor's linked source workflow; the workspace root is private and has no CLI `bin`. The build includes one command bundle at `runtime/cli.js` inside the built package, the API server and prebuilt frontend from `packages/visualizer/`, the runtime path-policy extension and only runtime assets, the README, licence and configuration reference that command output names. Command definitions and setup launchers are imported into the command bundle, not shipped as separate programs. Bundle private `@polyn/pi-crust-core` code into its consumers so the archive does not depend on an unpublished workspace package. Source ownership and contributor linking follow [Organize products as workspace packages](../workspace-layout/organize-products-as-workspace-packages.md).

**D2 — Put `.npmignore` in the built directory.** Exclude the build marker; enforce the complete archive file set with the archive check. Do not add a `files` list that would override `.npmignore`.

**D3 — Serve the UI and API on both configured ports from one Node process.** Share one routes table and fallback between listeners so existing run links and health probes retain their ports.

**D4 — Bind installed observe to loopback unless explicitly shared.** Parse `--host`, `--host <address>` and `--strictPort` in the launcher. Refuse `--open` and unknown flags. Pass the selected bind address through `CRUST_UI_HOST`; strip it from all source-mode child environments so a clone keeps Vite and its existing API listener.

**D5 — Set the package version before building and commit it with the distribution.** A published GitHub release identifies the selected product and supplies its SemVer version, without build metadata. The CLI retains its SemVer release tags with an optional leading `v`; the skills package uses a distinct `skills-v<version>` tag namespace. Version the selected package manifest, not the private workspace root, using `npm version --no-git-tag-version --allow-same-version` through package-scoped release tooling, and commit that version and distribution together to the release target branch. Never alter tags. Run repository commands from the workspace root rather than changing into a package to pick up different tooling settings.

**D6 — Publish the very archive that was checked.** Pack once, install that archive in a disposable prefix under the minimum Node without bun, exercise the commands and rendered UI, and publish that same file only after the code and archive checks pass. Dry-run the push before publishing, then push the release commit after publication.

**D7 — Derive the npm dist-tag from the target branch.** `main` maps to `latest`; another branch maps to its own name. Reject commit targets and branch names that cannot safely represent an npm dist-tag, including `latest` and names beginning with `v` or `V` followed by a digit.

**D8 — Set up the machine level only in `crust init`.** The built manifest declares no lifecycle scripts, so installing runs none of the package's code. When the machine configuration location is absent, `crust init` asks for the machine directory (default `$HOME/.pi-crust`) and whether to copy the inert examples (default yes). An existing machine configuration location is untouched, even when empty; declining examples creates an empty directory. `CRUST_MACHINE_CONFIG` supplies the location instead of the directory question. `CRUST_SKIP_MACHINE_CONFIG` declines setup; `--yes` takes defaults and is required when no terminal is attached. `crust update` never sets up the machine level. A non-default directory holds only while both `CRUST_MACHINE_CONFIG` and `CRUST_DATA_DIR` are set in the invoking environment or `.env` or `.env.local`; setup prints their absolute values. Repository setup keeps its template-owned environment example current.

**D9 — Publish the skills package independently.** Publish `@polyn/pi-crust-skills` from `packages/skills/` with its own version and checked archive. Do not include it in the CLI archive or require it to run `crust`. The CLI version and skills version need not match; the skill declares its supported CLI SemVer range and discovery schema version as decided in [Keep the skill portable and teach the CLI](../skill-design/keep-the-skill-portable-and-teach-the-cli.md). The skills archive includes the canonical portable skill, cookbooks and references, its compatibility metadata, and selected host-adapter resources; it excludes contributor skills, evaluation artifacts, credentials and the CLI runtime. Use an explicit package `files` allowlist for this source-authored skills archive; D2's built-directory ignore mechanism remains specific to the CLI. Skills release checks must verify the packed file set and host resource discovery. Apply checked-archive publication and branch-derived dist-tags to each product separately. A CLI-only change does not force a skills release, and skill-only guidance changes do not force a CLI release. Publishing remains an explicitly authorized release action, never a side effect of installing either package.

## Context

[Issue 210](https://github.com/losandes/pi-crust/issues/210) requires installation with npm on Node without bun while preserving the contributor's clone. The root manifest names TypeScript, so publishing it unchanged would not provide a Node executable. Publishing from the root with a different manifest would require changing that contributor contract; a separate built manifest avoids it.

The run reporter prints frontend links but probes the backend port. A single listener on either port would break one of those contracts. Moving the probe would change the run path outside this work. Two listeners over the existing routes retain both. The installed launcher binds explicitly because the API's source-mode listener otherwise binds every interface. Refusing `--open` avoids starting a platform browser opener; ignoring unsupported flags would silently discard the request.

A root `.npmignore` would not govern an archive packed from the built directory. The built directory already contains only package assets, and npm excludes `.npmignore` itself. A `files` list was rejected because it would supersede the chosen ignore mechanism.

Setting the version only in the built directory would leave the root version stale. Default `npm version` tagging would conflict with the release's existing tag. Versioning before the build makes the built manifest reflect the version committed with it, rather than using separate distribution and version commits.

Publishing a second pack operation would not establish that the checked bytes are the published bytes. Running only HTTP probes would not prove that the UI renders the trace; the archive check also opens Chromium. A gate integration test was rejected because registry installation belongs to release verification rather than every pull request.

Using `main` as the npm tag would not update the default npm installation. The explicit `latest` mapping supplies that contract; prereleases intended not to become default must target another branch.

A best-effort global `postinstall` hook was built on this branch and removed before any release. It acted only for a global install, when the package manager ran install scripts, when the configuration directory was absent and when the caller owned its nearest existing ancestor (or ownership was unavailable). It was a second, conditional path to placement that first setup already performs, so users could not rely on install-time placement. [pnpm's v10.0.0 release notes](https://github.com/pnpm/pnpm/releases/tag/v10.0.0) say dependency lifecycle scripts no longer run by default, and [Bun's lifecycle documentation](https://bun.sh/docs/install/lifecycle) says they run only for trusted packages; neither was tested for a global install of pi-crust or for setting `npm_config_global`. Taking defaults silently without a terminal was rejected: unattended setup must explicitly choose them. A pointer file recording a non-default machine directory was rejected: persistence belongs to the two location variables, not another lookup.

## Consequences

A release needs an `NPM_TOKEN` secret authorised for public publication, credentials able to push the release branch, registry access and Chromium. A skills release also needs registry access to install the pinned Pi its archive is loaded into; that check calls no model and needs no sign-in. The workflow is exercised operationally only by a real release. Publication can succeed before a subsequent push fails; a push dry-run narrows but does not eliminate that gap.

The release workflow commits the distribution; local verification builds outside the working tree and removes its output. Only the visualizer's source build directory stays ignored, so the repository gate does not leave that output untracked.

The archive check verifies that global installation creates no machine directory; first `crust init --yes` places examples without changing effective settings or the catalogue; existing machine configuration survives installation and setup byte for byte; and blocked placement is reported without failing repository setup, all in disposable homes. A script running `crust init` without a terminal on a machine with no configuration must pass `--yes` or set `CRUST_SKIP_MACHINE_CONFIG=true`. A person choosing another directory without setting both location variables gets the default locations, and init asks again. Existing data is not moved.

The installed CLI archive does not include every linked reference or cookbook, and command smoke checks deliberately stop before starting agents. These checks establish packaging, not provider authentication or live agent execution. The separately installed skills package owns its bundled user cookbooks and optional host adapters. Host evaluation and CLI syntax contracts are decided in [Keep the skill portable and teach the CLI](../skill-design/keep-the-skill-portable-and-teach-the-cli.md), not established by archive checks alone.

The workspace changes the old root-manifest ownership described in this record's historical context: product versions now belong to their own manifests. The skill can be revised and released independently, but its supported range must be checked against the executing CLI before it proposes operations. Neither installing the skills addon nor upgrading it installs a nested competing CLI.
