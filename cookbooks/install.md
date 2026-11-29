# Install

Install with Node 22.19.0 or later; no bun or clone is needed:

```sh
npm install -g @polyn/pi-crust
```

Contributors instead clone pi-crust and run these commands from its root, with bun's global bin directory on their PATH (see [Running your clone as `crust`](../CONTRIBUTING.md#running-your-clone-as-crust)):

```bash
bun install
bun link
```

Set a repository up from its Git root:

```bash
crust init
```

`<pi-crust>` is the package directory, wherever installed. Runtime code and prompts stay there; nothing copies them into the target repository.

## What is installed

A fresh install creates `pi-crust.toml`, the pi-crust configuration file for the repository. Its example tasks are commented out.

The repository's only pi-crust configuration file is `pi-crust.toml`. Defaults, Activities and lifecycles are read live from `<pi-crust>/runtime/config/`, then `~/.pi-crust/config/`, then that repository file. A package update reaches the next command without re-stamping. See the [configuration reference](../references/config.md).

Setup writes nothing under the repository's `.pi-crust/`, no `justfile` and no machine record, and leaves an existing `justfile` untouched. It creates no configuration or prompt directory. Legacy `.pi-crust/config/` and `.pi-crust/prompts/` directories are left untouched and are no longer read for runtime configuration or prompt overrides; viewer settings and added themes live in the machine configuration. A leftover `.pi-crust/config/crust.observe.yaml` or `.pi-crust/data/pi-crust-home` is not read or deleted. The report points to the reference's hand-migration instructions. Never delete execution history under `.pi-crust/data/` as part of configuration migration.

## Reinstall or refresh

```bash
crust update
# Or: crust init --refresh
```

Repeated setup creates `pi-crust.toml` when absent and clears obsolete stamped runtime paths. Existing repository files and run history are preserved. `--refresh` is accepted for compatibility; `--force` is its deprecated alias through 0.1.x, scheduled for removal in 0.2.0.

To generate the repository file separately, use `make-config.ts`. Unlike the installer, that command's explicit `--force` replaces the one TOML file; review and preserve existing contents first.

## Configure once for the machine

```bash
mkdir -p ~/.pi-crust/config
cp <pi-crust>/cookbooks/examples/crust.activities.machine.example.toml \
   ~/.pi-crust/config/crust.activities.toml
```

If the destination already exists, merge the tables by hand rather than overwrite it. The same three file names are accepted at machine and package level: `crust.config.toml`, `crust.activities.toml`, `crust.lifecycles.toml`. The repository wins on fields it explicitly sets. Tasks may be declared only in the repository's `pi-crust.toml`.

## Post-install checks

1. Run `crust list`; an unedited installation needs no task commands and lists the shipped catalogue.
2. Set credentials for the providers named by the effective roster, in the invoking environment or in `.env` or `.env.local`. Setup writes neither file and adds no ignore rule, so confirm the repository ignores any credential file you create.
3. Confirm Pi is on `PATH`, or set `PI_PATH`. Check model patterns with `pi --list-models`.
4. Run `crust config` to inspect effective settings and their sources. Uncomment example task tables in `pi-crust.toml` only after replacing their commands with the repository's real verification commands.
5. If an end-to-end agent smoke test is wanted, run `crust demo`. It starts agents and uses provider credentials; listing and configuration inspection do not.

A fresh file declares no tasks, so a run reports that no commands ran rather than executing a placeholder command. `check:install` verifies a disposable fresh installation's exact file set, inactive task examples and successful catalogue loading; it does not compare or rewrite an existing repository's configuration.
