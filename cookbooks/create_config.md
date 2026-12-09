# Create Config

Generate the repository's `pi-crust.toml`:

```bash
bun <pi-crust>/packages/crust/src/domains/setup/src/use-cases/make-config.ts
```

Run from the target repository root. The command copies the comment-only template, with inactive example tasks and no runnable commands. It refuses an existing file unless explicitly given `--force`. Preserve existing settings before using that option. The installer never replaces an existing repository TOML file, even with its refresh flag.

## Choose settings for this repository

Use `pi-crust.toml` for repository tasks and settings that differ from machine or package defaults. For file names and merge rules, see [Layers and precedence](../packages/crust/docs/config.md#layers-and-precedence) and [Defaults merging](../packages/crust/docs/config.md#defaults-merging).

## Declare repository commands

Uncomment a template task and substitute the repository's real command:

```toml
[task_config]
timeout_seconds = 300

[tasks.lint]
when = [{ on = "change", skip = ["diagnose", "test-tdd"] }]
match = ["**/*.ts", "**/*.tsx"]
run = "<your lint command> {{changed_paths}}"
```

The command shown is a placeholder, not a working verification command. Keep it commented out until replaced. The [Tasks reference](../packages/crust/docs/config.md#tasks) defines triggers, skip behavior, path selection and timeout semantics.

## Tune only differences

```toml
[defaults]
model = "anthropic/claude-opus-5"
thinking = "high"

[activities.build]
attempts = 3

[terminal.gh-pull-request]
delivery = { base = "develop" }
```

Put machine-wide preferences in the corresponding machine file instead of repeating them across repositories. A partial table retains every field earlier layers supplied; an unknown name creates a new entry and must provide all required fields after inheritance.

## Prompts and validation

For a new Activity, follow [Update Config](update_config.md#add-a-machine-only-activity). The [Prompts reference](../packages/crust/docs/config.md#prompts) defines directory resolution and required files.

Use `crust list` to inspect the catalogue and `crust config` for effective values and their sources. Listing permits an unused Activity with missing prompts; run startup checks the prompt files of the Activities actually selected.

Full field definitions and migration guidance are in the [configuration reference](../packages/crust/docs/config.md).
