# Configure pi-crust

Load this cookbook to change models, defaults, tools, Activities, planners, delivery, repository tasks, Lifecycles or run-data placement. Read `crust help <command>` for syntax, and use `crust config` to inspect effective values and their sources before choosing what to edit.

## Choose the reach of the change

Three layers combine in order: package defaults, machine configuration, then the repository's `pi-crust.toml`. A later layer wins for values it supplies. Never edit package defaults. For all repositories on this machine, edit files in `~/.pi-crust/config/` by default, or the directory `CRUST_MACHINE_CONFIG` names. For one repository, edit its `pi-crust.toml`.

Before any edit, show the developer the file and proposed change and wait for their word. Afterwards run `crust config` and `crust list` to confirm the configuration loads. Listing does not prove every selected Activity's prompt files will pass run-start validation.

The full field reference is the configuration reference that ships with the command line. This skill does not copy it.

## Change an Activity's model or thinking

Edit its table in the machine's `crust.activities.toml` or repository TOML. This example retunes an Activity named `build`, if offered:

```toml
[activities.build]
model = "<provider/model-id>"
thinking = "<supported-thinking-level>"
```

Use a fully qualified provider/model identifier. For a joined run, changing the model starts that agent fresh rather than continuing its earlier conversation. A partial table retains earlier fields.

## Change defaults

Edit `crust.config.toml` in the machine directory, or repository TOML, to change inherited settings:

```toml
[defaults]
model = "<provider/model-id>"
thinking = "<supported-thinking-level>"
```

Entries without their own value inherit the merged default.

## Replace a tool list

Set `tools` in the selected Activity table to the complete desired list of tool names supported by the coding agent. This replaces the earlier list; it does not append to it. An explicit empty list means no tools. An Activity that produces a handoff document needs a way to write it. Tool permissions do not replace write boundaries.

## Add an Activity for this machine

Choose a work-named Activity and create its prompt directory inside the developer's machine configuration directory. Write `system.md` and `user.md` there, and optionally `revise.md`. In the machine's `crust.activities.toml`, use that directory's absolute path. This example defines `spike`; replace the path with the actual absolute directory just created:

```toml
[activities.spike]
purpose = "Answer one throwaway question without changing the repository."
output = "researchOutput"
writes = ["{handoff}/spike.md"]
prompts = "<absolute-prompt-directory>"
```

A new entry inherits defaults but must supply its own required fields. Both required prompt files are validated before a run uses it. An absolute prompt directory is used as written, avoiding assumptions about the root for relative prompt paths.

## Tune a planner or delivery

Tune an existing planner under `[planners.<name>]` in the machine activities file or repository TOML, using its model or thinking settings. Configuration tunes planners; it cannot add or remove them.

For delivery, edit `[terminal.gh-pull-request]`, for example `delivery = { draft = true }`. Leave remote and base absent unless discovery chooses incorrectly. This changes the developer's configuration, not the terminal Activity's shipped prompts.

## Declare repository tasks

If the repository file is absent, use `crust init` through [get-started.md](get-started.md). In `pi-crust.toml`, uncomment the relevant task examples it wrote and replace every placeholder command with the repository's real command. Set the trigger, matching paths and timeout to the intended verification scope. Keep tasks repository-specific; do not put them in machine configuration.

## Define or change a Lifecycle

Read `crust list --json` to select available Activities. Define `[lifecycles.<name>]` in the machine's `crust.lifecycles.toml` or repository TOML. This example defines `quick` using example Activities only if the live catalogue offers them:

```toml
[lifecycles.quick]
description = "Plan, build and review."
stages = [
  { name = "work", serial = ["plan", "build"] },
  { name = "accept", concurrent = ["outcome-review", "code-review"] },
]
```

Stages execute in array order. A serial list runs one Activity after another; a concurrent list runs Activities at once in the same tree. Use concurrency only when writes are disjoint and neither Activity needs the other's unfinished work.

To change a Lifecycle, restate every Stage to retain: a later `stages` list replaces the earlier list whole, not by name or index. Changing only `description` retains the earlier Stages. A Lifecycle names Activities, not planners, and it does not define their models or prompts.

These declarations are refused:

| Declaration                                                                              | Reason                                              |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Both strategies, neither strategy, an empty Activity list or an unknown Stage key        | A Stage needs one nonempty, unambiguous strategy    |
| Duplicate Stage names                                                                    | An approval point could not identify one Stage      |
| One Activity repeated inside a Stage                                                     | It could race itself under concurrency              |
| Concurrent overlapping writes                                                            | Activities could overwrite each other's work        |
| A judge and writer sharing a concurrent Stage                                            | The judge would read unfinished work                |
| An import entry inside a Lifecycle                                                       | Use `crust run --import <source>` at launch instead |
| A terminal Activity before the last position of the last Stage, or in a concurrent Stage | Delivery follows the settled chain                  |

## Keep one repository's data inside it

Set this in the repository's `pi-crust.toml`:

```toml
[defaults]
data_dir = "{primary_worktree}/.pi-crust/data"
```

Before the first run with this setting, add `.pi-crust/data/` to that repository's `.gitignore`. The primary-worktree placeholder keeps linked worktrees together. Changing placement affects later runs only; existing history stays where it was recorded. Never delete a data directory during configuration changes. [housekeeping.md](housekeeping.md) covers deliberate removal of old runs.
