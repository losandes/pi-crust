# pi-crust for Claude Code

The `pi-crust` plugin in the `polyn` marketplace exposes the portable pi-crust skill directly from `packages/skills/skills/pi-crust/`. There is no second authored copy. The skill guides you through the `crust` command line by intent and shows commands before running them.

## Requirements

Install `crust` separately using the [installation guide](../../../../docs/install.md). This plugin does not install `crust`. The skill checks your installed CLI against its supported versions before discovery.

The plugin commands below were exercised with `2.1.323 (Claude Code)` using isolated configuration, a local checkout and a scratch git source. Interactive skill selection and invocation await the developer-run [manual scenarios](manual-scenarios.md).

## Add the marketplace

Add the GitHub repository as a marketplace. Not yet verified: this command works only once this change is on the default branch of losandes/pi-crust.

```sh
claude plugin marketplace add losandes/pi-crust
```

## Install

```sh
claude plugin install pi-crust@polyn
claude plugin details pi-crust
```

The inventory lists `Skills (1)  pi-crust`, with zero agents, hooks, MCP servers and LSP servers.

## Use

Invoke the marketplace-installed skill as `/pi-crust:pi-crust <request>`, for example `/pi-crust:pi-crust what can I run here?`. Claude Code does not allow the `pi-crust:` prefix to be dropped. The `/crust` shortcut exists only in Pi.

A plain request that mentions `crust`, without naming the skill, also selects it: `How do I ship a change with crust?`. The manual scenarios verify this selection and the explicit invocation in an interactive session; neither request authorizes starting a run.

## Update

```sh
claude plugin update pi-crust@polyn
```

With no declared plugin version, this installs a new copy when a commit has changed `packages/skills/` since the installed copy, independently of npm releases. Restart Claude Code to apply it.

## Remove

```sh
claude plugin uninstall pi-crust@polyn
claude plugin marketplace remove polyn
```

## Load from a clone

`<pi-crust>` is the path to your clone. After removing any existing `polyn` marketplace, add that path and use the install commands above:

```sh
claude plugin marketplace add <pi-crust>
```

A local-path marketplace makes Claude Code read `packages/skills` in place. An edit to the portable skill is served at the next session start.

Alternatively, load the skill for one session without installing anything:

```sh
claude --plugin-dir <pi-crust>/packages/skills
```

Without a manifest, this load takes its plugin name from the directory, `skills`, so invoke `/skills:pi-crust <request>` in that session, not `/pi-crust:pi-crust`. Its inventory was checked with the same `--plugin-dir` option; starting the interactive session remains a manual scenario.
