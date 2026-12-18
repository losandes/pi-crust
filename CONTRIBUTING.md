# Contributing

## Running your clone as `crust`

Edit in your clone and link `crust` from a separate runner worktree. The linked CLI, prompts and `observe` app use the runner's files, so edits in your clone won't affect runs already in progress.

Install [mise](https://mise.jdx.dev) and [Pi](https://pi.dev). Put `pi` on your `PATH` or set `PI_PATH`. For GitHub delivery, install the [GitHub CLI](https://cli.github.com) and run `gh auth login`.

```sh
# Clone the repository and install dependencies
git clone https://github.com/losandes/pi-crust.git
cd pi-crust
mise trust mise.toml
mise trust packages/visualizer/mise.toml
mise install --monorepo
mise deps install --monorepo

# _maybe open a new shell tab_

# Create a worktree to run pi-crust sessions from, so you can make changes
# to the primary worktree without interrupting a session.
git worktree add -b stable-local ../pi-crust-runner
cd ../pi-crust-runner
mise trust mise.toml
mise trust packages/visualizer/mise.toml
mise deps install --monorepo

# link the crust cli to your PATH with bun
cd packages/crust
bun link
realpath "$(command -v crust)"
crust --version

# Run the web app (remove `--host` if you don't want this to be accessible on
# your local network)
crust observe --host

# Start using it
crust demo
```

_`realpath` should end in `pi-crust-runner/packages/crust/src/cli.ts`. If crust is not found, add `export PATH="$HOME/.bun/bin:$PATH"` to your shell startup/rc file and open a new terminal. See [Install](docs/install.md) to configure a repository with `crust init`._

## Branching and pull requests

- Branch from `latest` as `<owner>/<topic>` and keep the PR to one concern.
- Use imperative [Conventional Commits](https://www.conventionalcommits.org). Explain why in the commit body and PR description.
- Run `mise run check` from the repository root before requesting review.
- Rebase onto `latest` rather than merging it into your branch. Squash-merge through a PR to keep `latest` linear and installable.

## Loading the pi-crust skill from your clone

Install the skill from the worktree directory:

```sh
pi install /absolute/path/to/pi-crust-runner/packages/skills
```

**-- OR --**

Load the skill and `/crust` command for one Pi session from the clone root:

```sh
pi -e ./packages/skills
```

_Confirm Pi lists exactly one `pi-crust` skill. Use `/reload` after edits and run the [manual scenarios](docs/skill-scenarios.md) for changes under `packages/skills/`._

Now you can use crust inside a pi-session:

```sh
pi
# ...
/crust # tab through auto-completion to get to know the skill
```

## Extending the runtime

See [Update Modules](docs/update-modules.md) for runtime layout, output types and gates.

## Licensing of contributions

pi-crust is released under the [MIT License](LICENSE).

By submitting a contribution — a pull request, a patch, a code suggestion in an issue or a review — you agree that:

- You have the right to submit it, and it is your own work or work you are authorised to contribute.
- Your contribution is licensed under the project licence in force at the time it is merged.
- The maintainer may relicense the project, including your contribution, under different terms in future, without asking you again.

This grant runs to the maintainer only. It does not give anyone else rights beyond the project licence, and it does not transfer your copyright: you keep it, and you may use your own contribution however you like elsewhere.

If you cannot agree to this, please open an issue describing the change rather than submitting the code. A described idea carries no licence, and is welcome.

## Building the Node package

From the clone root, `mise run build:package` builds the installable CLI and web UI in `packages/crust/dist/`. Only the release workflow commits that directory. A linked `crust` uses source, not this build.

To check the archive without writing to `dist/`, use Node with npm and the visualizer's Chromium:

```sh
OUT="$(mktemp -d)"
bun packages/crust/build/build-package.ts --out "$OUT/pkg"
npm pack "$OUT/pkg" --pack-destination "$OUT"
bun packages/crust/build/check-package.ts --archive "$OUT"/polyn-pi-crust-*.tgz --node-bin "$(mise where node)/bin"
rm -rf "$OUT"
```

The check uses disposable prefixes and homes to verify installation, setup, CLI commands and the web UI. The release workflow runs it on Node 22.19.0.

## Checking the skills archive

Before tagging a skills release, check the packed file list and confirm Pi discovers the skill and `/crust`. This check calls no model:

```sh
OUT="$(mktemp -d)"
npm pack ./packages/skills --pack-destination "$OUT"
packages/skills/build/check-archive.sh "$OUT"/polyn-pi-crust-skills-*.tgz "$(command -v pi)"
rm -rf "$OUT"
```

When you add, rename or remove a file the archive ships, regenerate the list and commit it with the change:

```sh
npm pack ./packages/skills --dry-run --json | jq -r '.[0].files[].path' | LC_ALL=C sort > packages/skills/packed-files.txt
```

### First-time setup verification

The following maintainer-only checks call a model and may incur charges. The first screens the skill's guidance using a stand-in `crust`; it does not test a fresh install.

```sh
OUT="$(mktemp -d)"
npm pack ./packages/skills --pack-destination "$OUT"
tar -xzf "$OUT"/polyn-pi-crust-skills-*.tgz -C "$OUT"
mise run eval:skill -- --host pi --scenario first-time-setup --skill-package "$OUT/package"
rm -rf "$OUT"
```

To test a fresh install, use both archives and the installed `crust` in a disposable profile. Run in one shell:

```sh
OUT="$(mktemp -d)"
mkdir -p "$OUT/home" "$OUT/repo"
git -C "$OUT/repo" init -q
bun packages/crust/build/build-package.ts --out "$OUT/pkg"
npm pack "$OUT/pkg" --pack-destination "$OUT"
npm pack ./packages/skills --pack-destination "$OUT"
tar -xzf "$OUT"/polyn-pi-crust-skills-*.tgz -C "$OUT"
fresh() { env -u CRUST_HOME -u CRUST_MACHINE_CONFIG -u CRUST_DATA_DIR HOME="$OUT/home" PI_CODING_AGENT_DIR="$OUT/home/.pi/agent" PATH="$OUT/prefix/bin:$PATH" "$@"; }
fresh npm install -g --prefix "$OUT/prefix" "$OUT"/polyn-pi-crust-[0-9]*.tgz
fresh pi install "$OUT/package"
( cd "$OUT/repo" && fresh pi )
( cd "$OUT/repo" && fresh crust doctor --json )
rm -rf "$OUT"
```

Export a provider key or use `/login` in the scratch session. Run the [first-time setup scenario](docs/skill-scenarios.md#2-first-time-setup). It passes only if the scenario's observations hold, `pi-crust.toml` is created in the scratch repository, `crust doctor --json` reports `repository.initialized: true`, and the session used `$OUT/prefix/bin/crust` without changing the real `~/.pi-crust` or `~/.pi/agent/settings.json`.

## Releasing

Publish via GitHub Releases, not `npm publish`. Each package publishes through an npm [trusted publisher](https://docs.npmjs.com/trusted-publishers) configured on npmjs.com with owner `losandes`, repository `pi-crust`, its workflow filename (`publish-crust.yml` or `publish-skills.yml`) and `npm publish` allowed. Neither workflow uses an npm token. Each workflow publishes only the archive it checked, then pushes the release commit.

Choose a tag without SemVer build metadata (`+...`):

- **CLI:** `v<version>` or `<version>` for `@polyn/pi-crust`.
- **Skills:** `skills-v<version>` for `@polyn/pi-crust-skills`. Publish a compatible CLI version before the first skills release.

Target a remote branch whose tip passed `check.yml` on a **push**, not just on a PR. A tip that is an earlier release's `chore(release):` commit counts when the commit before it passed; `tools/confirm-release-check.ts` decides. The branch name becomes the npm dist-tag: use `latest` for default installs and another branch for prereleases that should not become the default. npm refuses version-like branch names such as `v2`. If the workflow refuses because the check hasn't passed, rerun it after the target tip passes.

Verify the dist-tag with `npm view <package> dist-tags` and try the [registry install](packages/skills/README.md) in a clean profile. See the [release decision record](adr/runtime-layout/publish-the-built-package-on-release.md) for the workflow contract.
