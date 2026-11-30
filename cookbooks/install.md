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

`<pi-crust>` is the package directory, wherever installed. Commands execute its runtime code and prompts directly.

## What is installed

`crust init` creates a missing `pi-crust.toml` from the comment-only repository template. Enable verification by uncommenting its example tasks and supplying the repository's real commands. Existing repository files and execution history are preserved.

When the machine configuration directory is absent, setup copies the shipped examples from `templates/machine/config/` into it (`~/.pi-crust/config` by default, or `CRUST_MACHINE_CONFIG`). The examples are inert until copied to an active name. Setup never adds to, replaces or removes anything in an existing machine configuration directory, even an empty one; deleted examples are not restored. A placement failure is reported but does not fail repository setup.

A global npm install also places the examples when npm runs install scripts, without failing the install if placement is unavailable. pnpm skips install scripts by default; when the hook is skipped (including npm's `--ignore-scripts`), the first `crust init` places the examples instead.

The [configuration reference](../references/config.md#layers-and-precedence) defines the package, machine and repository layers. Commands read them on each invocation, so package and machine edits take effect on the next command.

## Reinstall or refresh

```bash
crust update
# Or: crust init --refresh
```

`crust update` repeats setup, preserving an existing `pi-crust.toml` and removing only the retired runtime paths in the [installer's `ORPHANED` list](../scripts/install.ts). `--refresh` is accepted for compatibility; `--force` is its deprecated alias through 0.1.x, scheduled for removal in 0.2.0. For older installations, follow [configuration migration](../references/config.md#configuration-that-is-no-longer-read); keep execution history intact.

To generate the repository file separately, use `make-config.ts`. Unlike the installer, that command's explicit `--force` replaces the one TOML file; review and preserve existing contents first.

## Configure once for the machine

Activate an example the first setup placed:

```bash
cp ~/.pi-crust/config/crust.activities.example.custom-activities.toml \
   ~/.pi-crust/config/crust.activities.toml
```

If `~/.pi-crust/config` already existed before setup, copy an example by hand. For a global npm install, `<pi-crust>` is `$(npm root -g)/@polyn/pi-crust`:

```bash
cp <pi-crust>/templates/machine/config/crust.activities.example.custom-activities.toml \
   ~/.pi-crust/config/crust.activities.toml
```

Use the directory selected by `CRUST_MACHINE_CONFIG` instead when set.

If the destination already exists, merge the tables by hand rather than overwrite it. Use [Update Config](update_config.md) to retune Activities and [Create Config](create_config.md) to declare repository tasks.

## Post-install checks

1. Run `crust list`; an unedited installation needs no task commands and lists the shipped catalogue.
2. Set credentials for the providers named by the effective roster, in the invoking environment or in `.env` or `.env.local`. Confirm the repository ignores any credential file you create; see [environment loading](../references/config.md#environment-variables-and-provenance).
3. Confirm Pi is on `PATH`, or set `PI_PATH`. Check model patterns with `pi --list-models`.
4. Run `crust config` to inspect effective settings and their sources. Uncomment example task tables in `pi-crust.toml` only after replacing their commands with the repository's real verification commands.
5. If an end-to-end agent smoke test is wanted, run `crust demo`. It starts agents and uses provider credentials; listing and configuration inspection do not.
