# Update a Lifecycle

Edit `[lifecycles.<name>]` in the layer that owns the change: `~/.pi-crust/config/crust.lifecycles.toml` for this machine or `pi-crust.toml` for one repository. Follow [Create a Lifecycle](create_lifecycle.md) for a new entry; [configuration precedence](../packages/crust/docs/config.md#layers-and-precedence) defines how layers combine.

## Replace a stage list

A lifecycle's `stages` is one ordered array. Naming it in a later layer replaces the earlier array whole; no Stage is merged by name or index. Restate every Stage you want retained:

```toml
[lifecycles.quick]
stages = [
  { name = "implement", serial = ["test", "build"] },
  { name = "accept", concurrent = ["outcome-review", "code-review"] },
]
```

Its earlier description survives when not stated here. To change only the description, set just `description` in the table.

## Add or move Activities

Position inside a `serial` list is execution order. Stages run in array order, so moving a Stage changes the progression. A lifecycle names existing Activities, never a Planner. Inspect the merged catalogue with `crust list` before selecting names.

To make a Stage serial again, replace `concurrent = [...]` with `serial = [...]`. Do not delete the strategy key: exactly one is required. To split a Stage, replace its entry with two named entries at the same position:

```toml
[lifecycles.quick]
stages = [
  { name = "prepare", serial = ["test"] },
  { name = "deliver", serial = ["build"] },
]
```

Splitting a serial chain preserves its Activity order and creates another Stage boundary for before and after tasks.

## Machine preferences

Set a lifecycle table in `~/.pi-crust/config/crust.lifecycles.toml` to use it across repositories. A repository's `pi-crust.toml` still wins for fields it states. The machine examples are in `<pi-crust>/packages/crust/templates/machine/config/`; merge them by hand if the destination already exists.

## What is refused

| Declaration                                                                       | Reason                                                                     |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Both `serial` and `concurrent`, neither, an empty list or unknown stage keys      | A stage needs one unambiguous execution strategy and non-empty Activities. |
| Duplicate Stage names                                                             | An approval point could not identify one Stage.                            |
| One Activity repeated within a Stage                                              | It would race itself under concurrency.                                    |
| Concurrent overlapping writes                                                     | The Activities can overwrite each other's work.                            |
| Judging and writing Activities sharing a concurrent Stage                         | The judge would read unfinished work.                                      |
| `import` anywhere in a Lifecycle                                                  | Use `--import <source>` when starting the run instead.                     |
| A terminal Activity anywhere but last in the last Stage, or in a concurrent Stage | Delivery runs after the rest of the chain settles.                         |

For `import`, follow [Importing referenced work](../references/handoff.md#importing-referenced-work). Check the merged result with `crust list` and the effective stage names with `crust config`; starting a run additionally validates the prompt files it uses.
