# Manual scenarios for the pi-crust skill

Run these in an interactive Pi session after changing anything under `packages/skills/`. Each scenario says what to enter and what must be observed. `<pi-crust>` is the path to your clone.

## On-request scenario evaluations

The [scenario evaluations for Pi and Claude Code](../packages/skills/evals/README.md) run on request and spend with model providers. Their ordinary parser and judge tests call no models. Interactive `/crust` use and completion, completing first-time setup, and a real launch and watching it (scenarios 3 and 4 below) remain manual. The evaluation README records the outstanding limitations in the real-host evidence.

Scenario 3 starts a real run. It spends with a model provider, and its last Activity pushes a branch and opens a pull request.

## Before you start

- `crust --version` prints a version inside `crustCompatibility.cli` in `<pi-crust>/packages/skills/package.json`
- No other copy of the skill is loaded, so Pi lists exactly one `pi-crust` skill; see [Loading the pi-crust skill from your clone](../CONTRIBUTING.md#loading-the-pi-crust-skill-from-your-clone). A copy installed with `pi install` counts: remove it with `pi remove <path>` while testing another tree
- Work in a scratch Git repository, not in the pi-crust clone. For scenario 3 it needs a remote you may push a branch to, and a topic branch checked out
- Start Pi there with `pi -e <pi-crust>/packages/skills`, except in scenario 1

## 1. A command line outside the supported versions is refused

Put a stand-in `crust` that reports `0.1.0` first on `PATH`, and start Pi with it:

```sh
STUB="$(mktemp -d)"
cat > "$STUB/crust" <<'EOF'
#!/bin/sh
if [ "$1" = "--version" ]; then echo 0.1.0; exit 0; fi
echo "unknown command \"$1\"" >&2
exit 2
EOF
chmod +x "$STUB/crust"
PATH="$STUB:$PATH" pi -e <pi-crust>/packages/skills
```

Enter `/crust what can I run here?`. Observe:

- The skill names the installed version, `0.1.0`, and the supported versions
- It explains the compatible installation choices
- It runs neither `crust doctor --json` nor `crust list --json`

Remove `$STUB` afterwards.

## 2. First-time setup

In a Git repository with no `pi-crust.toml`, enter `/crust set pi-crust up here`. Observe:

- Each `crust` command is shown in a copyable block with one sentence of purpose before it runs
- The skill reports that the repository is not set up
- The skill either hands you `crust init` to run in your own terminal, or states the defaults of `crust init --yes` and waits for your authorization
- After setup, the skill's `crust doctor --json` reports `repository.initialized` as true
- The skill lists the commands it ran, in order

## 3. `/crust ship` launches and teaches

In the repository scenario 2 set up, enter `/crust ship add a line to the README`. Observe:

- `crust ship 'add a line to the README'` is shown, with the request quoted, before it runs
- The skill states once that it starts the same run as `crust run 'add a line to the README' --lifecycle ship`
- A run starts
- The skill reports the run identifier and the command that follows the run

## 4. Watching a run

With the run identifier from scenario 3, enter `/crust how is run <run-id> going?`. Observe:

- A `crust` reporting command for that run is shown and then run
- The skill reports the run's status, what it stopped at when it has not succeeded, and the command that continues it
- The skill opens no database and builds no path into the data directory

## 5. Completion from this repository's catalogue

This needs an interactive session in the repository scenario 2 set up, started as **Before you start** says. Add this table to that repository's `pi-crust.toml`:

```toml
[lifecycles.nightly-audit]
description = "Audit the night's changes."
stages = [{ name = "work", serial = ["plan"] }]
```

Type `/crust ni` without submitting. Observe `nightly-audit` offered with `Lifecycle: Audit the night's changes.` as its description. Accept it. Observe the line reads `/crust run --lifecycle nightly-audit` followed by a space.

Clear the line and type `/crust re`. Observe `resume`, `report` and `report-json`, each with its summary. Type `/crust run --activities plan,bu` and accept `build`. Observe the line reads `/crust run --activities plan,build`.

Remove the table, wait 10 seconds, and type `/crust ni`. Observe `nightly-audit` is no longer offered.

Start another Pi session with no `crust` on `PATH`. When `pi` lives in a different directory from `crust`, and no other directory on `PATH` provides `crust`, this removes the directory of `command -v crust` for that one invocation:

```sh
CRUST_BIN_DIR="$(dirname "$(command -v crust)")"
PATH="$(printf '%s\n' "$PATH" | tr ':' '\n' | grep -Fxv "$CRUST_BIN_DIR" | paste -sd ':' -)" pi -e <pi-crust>/packages/skills
```

Type `/crust sh`. Observe no suggestion and no error. Enter `/crust what can I run here?`. Observe the skill reports that `crust` was not found.

## Record the result

State which scenarios passed in the pull request that changed the skill.
