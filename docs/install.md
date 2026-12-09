# Install

Install with Node 22.19.0 or later; no bun or clone is needed:

```sh
npm install -g @polyn/pi-crust
```

Contributors instead clone pi-crust and run these commands from its root, with bun's global bin directory on their PATH (see [Running your clone as `crust`](../CONTRIBUTING.md#running-your-clone-as-crust)):

```bash
bun install
( cd packages/crust && bun link )
```

Set a repository up from its Git root:

```bash
crust init
```

`<pi-crust>` is the CLI package directory: `packages/crust` in a checkout and `$(npm root -g)/@polyn/pi-crust` for a global npm install. Commands execute its runtime code and prompts directly.

## What is installed

Installation changes nothing at the machine level. `crust init` alone sets it up, and creates a missing `pi-crust.toml` from the comment-only repository template. Enable verification by uncommenting its example tasks and supplying the repository's real commands. Existing repository configuration and execution history are preserved.

Setup also writes `.env.pi-crust.example` beside `pi-crust.toml`, and replaces that template-owned example whenever its bytes differ from the installed package's template. It lists every user-settable pi-crust environment variable with an example value. It holds no secrets and is never read by `crust`: copy relevant variables into `.env` or `.env.local`, or export them in the invoking environment. In repositories whose ignore rules match `.env.*`, it stays untracked unless the repository adds an exception.

When the machine configuration location is absent, `crust init` asks which machine directory to use (default `$HOME/.pi-crust`, holding `config/` and `data/`), then whether to copy the shipped examples (default yes). Relative answers resolve from the repository root; `~` expands to your home. If `CRUST_MACHINE_CONFIG` already names an absent location, that location is used and only the copy question is asked. Both answers are collected before setup writes anything. A directory containing only run data does not suppress the questions.

The examples from `<pi-crust>/templates/machine/config/` are inert until copied to an active name. Declining them creates an empty configuration directory so later setup asks nothing; copy examples by hand when wanted. Setup never adds to, replaces or removes anything in an existing machine configuration directory, even an empty one; deleted examples are not restored. Choosing a directory that already contains `config/` leaves it untouched and does not ask the copy question. A creation or placement failure is reported but does not fail repository setup.

A non-default choice works from then on only while both `CRUST_MACHINE_CONFIG=<chosen>/config` and `CRUST_DATA_DIR=<chosen>/data` are set. Setup prints the absolute values. Export them in the environment that starts `crust`, or put them in `.env` or `.env.local` at or above each repository. Without them, `crust` uses the default locations and `crust init` asks again. Setup records no pointer and moves no existing data.

For unattended setup use `crust init --yes`: it reads no input and takes the defaults, including copying examples, or uses the location `CRUST_MACHINE_CONFIG` names. Without a terminal, first setup refuses before writing anything unless `--yes` is given or machine setup is skipped.

Set `CRUST_SKIP_MACHINE_CONFIG=true` or `1` to skip the machine level entirely while still setting up the repository. `false`, `0`, an empty value or unset allows setup. Values ignore letter case and one matching pair of surrounding single or double quotes; any other non-empty value stops `crust init` before it changes anything, even when machine configuration exists.

The [configuration reference](../packages/crust/docs/config.md#layers-and-precedence) defines the package, machine and repository layers. Commands read them on each invocation, so package and machine edits take effect on the next command.

## Reinstall or refresh

```bash
crust update
```

`crust update` repeats repository setup only, never asks questions or sets up the machine level, and keeps the example environment file current. It preserves an existing `pi-crust.toml` and removing only the retired runtime paths in the [installer's `ORPHANED` list](../packages/crust/src/domains/setup/src/use-cases/install.ts). `crust init --refresh` behaves exactly as `crust init`, including machine-level setup. `--refresh` is accepted for compatibility; `--force` is its deprecated alias through 0.1.x, scheduled for removal in 0.2.0. For older installations, follow [configuration migration](../packages/crust/docs/config.md#configuration-that-is-no-longer-read); keep execution history intact.

To generate the repository file separately, use `make-config.ts`. Unlike the installer, that command's explicit `--force` replaces the one TOML file; review and preserve existing contents first.

## Configure once for the machine

Activate an example the first setup placed:

```bash
cp ~/.pi-crust/config/crust.activities.example.custom-activities.toml \
   ~/.pi-crust/config/crust.activities.toml
```

If `~/.pi-crust/config` already existed before setup, copy an example by hand. The CLI package directory `<pi-crust>` is `packages/crust` in a checkout and `$(npm root -g)/@polyn/pi-crust` for a global npm install:

```bash
cp <pi-crust>/templates/machine/config/crust.activities.example.custom-activities.toml \
   ~/.pi-crust/config/crust.activities.toml
```

Use the directory selected by `CRUST_MACHINE_CONFIG` instead when set.

If the destination already exists, merge the tables by hand rather than overwrite it. Use [Activities, Planners and terminal entries](../packages/crust/docs/config.md#activities-planners-and-terminal-entries) to retune Activities and [Tasks](../packages/crust/docs/config.md#tasks) to declare repository tasks.

## Post-install checks

1. Run `crust list`; an unedited installation needs no task commands and lists the shipped catalogue.
2. Set credentials for the providers named by the effective roster, in the invoking environment or in `.env` or `.env.local`. Confirm the repository ignores any credential file you create; see [environment loading](../packages/crust/docs/config.md#environment-variables-and-provenance).
3. Confirm Pi is on `PATH`, or set `PI_PATH`. Check model patterns with `pi --list-models`.
4. Run `crust config` to inspect effective settings and their sources. Uncomment example task tables in `pi-crust.toml` only after replacing their commands with the repository's real verification commands.
5. If an end-to-end agent smoke test is wanted, run `crust demo`. It starts agents and uses provider credentials; listing and configuration inspection do not.
