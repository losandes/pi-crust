# Get started

Load this cookbook for installation choices, first repository setup, an optional first run, or learning which commands exist. Read `crust help <command>` for the syntax of each available command used below.

## Choose an installation

For a missing or unsupported executable, explain two choices. The published command line needs Node 22.19.0 or later; choose a release within the supported versions in [SKILL.md](../SKILL.md). Show the npm installation command for the developer to run, selecting a compatible release rather than assuming the current default release is compatible:

```sh
npm install -g @polyn/pi-crust
```

Do not run an installation unless the developer asks for that installation. A contributor running pi-crust from a clone instead follows the linking procedure in that repository's contributing guide; do not reproduce it here. After installation or a version change, repeat Startup from step 1.

`crust --version` answers which version the selected executable runs. For a supported version, `crust doctor --json` answers what setup needs attention:

- `repository.detected` says whether a Git repository was found. If false, ask where the developer means to work.
- `repository.initialized` says whether the selected repository configuration is a readable regular file, not whether it parses. If false, recommend repository setup before a launch; inspect errors too, since an unreadable file must not be mistaken for an absent one.
- `machine.present` says whether the selected machine configuration directory exists. An empty directory or one holding only inert examples counts as present, not as enabled settings. If false, explain that machine setup is absent; package defaults can still be used.
- `config.valid` says whether the effective layers loaded and validated. If false, use `config.errors` to explain the needed repair before a launch. Report relevant `config.warnings` without treating warnings alone as invalid configuration. Missing setup alone does not make configuration invalid.

## Set up a repository

Run first setup from the repository root:

```sh
crust init
```

When machine configuration is absent, setup asks for the machine directory, default `$HOME/.pi-crust`, and whether to copy the shipped examples, default yes. If `CRUST_MACHINE_CONFIG` already names the location, it skips the directory question. Declining examples creates an empty configuration directory. Examples are inert until activated in the developer's configuration.

Setup creates `pi-crust.toml` when absent and writes `.env.pi-crust.example`, keeping that template-owned example current. It never replaces an existing `pi-crust.toml`, changes an existing machine configuration directory, or removes run data. First setup is interactive; hand it to the developer's terminal as [SKILL.md](../SKILL.md) requires.

Before offering unattended setup, explain all its defaults: `crust init --yes` reads no input, uses `$HOME/.pi-crust` or the location `CRUST_MACHINE_CONFIG` names, and copies the examples. Use it only after the developer authorizes those defaults. `CRUST_SKIP_MACHINE_CONFIG=true` skips the machine level while still setting up the repository. A non-default machine directory works afterwards only while both `CRUST_MACHINE_CONFIG` and `CRUST_DATA_DIR` are set in the invoking environment or `.env` or `.env.local`; use the absolute values setup prints.

## Confirm readiness

Set provider credentials in the environment or `.env` or `.env.local`. Never print them, and ensure the repository ignores any file holding credentials. `.env.pi-crust.example` lists variables to copy; it is not loaded as configuration. The coding agent pi-crust runs must be on `PATH`.

Inspect effective settings and confirm the catalogue loads:

```sh
crust config
crust list
```

For repository verification, edit the commented task examples in `pi-crust.toml` only after replacing their commands with this repository's real commands; [configure.md](configure.md) covers the change.

`crust demo` is an optional first run, not an installation check. It starts agents and spends with a provider, so run it only on the developer's word.

To learn the command line, `crust help` gives the commands and current catalogue, `crust help <command>` narrows to one operation, and `crust default` lists command names and summaries. For choosing work from the catalogue, load [choose-a-lifecycle.md](choose-a-lifecycle.md).
