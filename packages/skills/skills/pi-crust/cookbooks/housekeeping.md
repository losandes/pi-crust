# Housekeeping

Load this cookbook to refresh repository setup, upgrade the command line, or forget old runs. Read `crust help <command>` for syntax before composing the operation.

## Refresh repository setup

`crust update` repeats repository setup, asks nothing and never sets up the machine level. It adds a missing `pi-crust.toml`, keeps an existing one, and brings `.env.pi-crust.example` up to date. It preserves run data.

## Forget old runs deliberately

`crust prune <age>` describes eligible runs across the selected store and is a dry run unless `--yes` is given. Start with the dry run and report what it would forget. This example previews runs older than fourteen days:

```sh
crust prune 14d
```

To narrow the operation to one working tree, add `--tree <working-tree>` before previewing. Only after the developer has read the preview and said to delete, add `--yes` to the same command and scope:

```sh
crust prune 14d --yes
```

Deletion removes the runs from disk and from the trace together and cannot be undone. Never delete a data directory by hand. Changing a configured data directory does not move or erase existing history.

## Upgrade the command line

Use the developer's own installation method to upgrade `crust` itself. Show the appropriate command for them to run; do not run it as part of housekeeping. After the upgrade, repeat Startup from step 1 in [SKILL.md](../SKILL.md). [get-started.md](get-started.md) explains compatible installation choices.
