# Runtime

This directory holds the package code for pi-crust's repeatable **agents plus code** workflows. Deterministic TypeScript owns sequencing, retries, and acceptance; coding agents work inside bounded activity runs; typed JSON envelopes carry context between them; every event streams into SQLite as it happens.

## Runtime execution

Commands execute this package's runtime. See [Install](../../docs/install.md) for repository setup, [configuration](docs/config.md) for settings and migration, and [Contributing](../../CONTRIBUTING.md#running-your-clone-as-crust) for running a source clone.

## Agent-assisted operation

Load [the pi-crust skill](../skills/skills/pi-crust/SKILL.md) to set up, configure, launch or observe workflows. It routes each request to its task cookbook.

The optional skills addon guides a developer through `crust` by intent; it does not install `crust`. Install it in Pi with the command below. [The addon's README](https://github.com/losandes/pi-crust/blob/latest/packages/skills/README.md) covers Claude Code and other hosts.

```sh
pi install npm:@polyn/pi-crust-skills
```

## Layout

```text
packages/crust/src/
├── cli.ts             crust command; runs the selected definition in process
├── commands/          Command definitions and their tests
│   ├── index.ts       Static command registry
│   ├── _args/         One parser, shared specs and usage rendering
│   ├── _data/         Shared command-line I/O
│   ├── _use-cases/    Shared command behavior
│   └── <name>/
│       ├── index.ts
│       └── index.test.ts
├── config/            Package TOML defaults
├── domains/
│   ├── activities/   Activity registration and execution
│   ├── agents/       coding-agent hosts and their I/O
│   ├── config/       configuration and its layers
│   ├── gates/        acceptance, disputes and regressions
│   ├── handoff/      inter-Activity artifacts and session documents
│   ├── imports/      referenced work and provenance
│   ├── observation/  trace UI launch and asset resolution
│   ├── planning/     Activities and Lifecycles turned into a plan
│   ├── policy/       governed paths and deterministic checks
│   ├── runs/         run execution and orchestration
│   ├── setup/        repository and machine setup
│   ├── trace/        the trace store and its readers
│   └── workspace/    Git, worktrees, roots and data paths
├── lib/
│   ├── contracts/    shared types and schemas
│   ├── system/       process, filesystem, clock and ID primitives
│   └── terminal/     terminal output and clipboard integration
├── testing/
├── prompts/
└── extensions/
```

The [workspace layout record](../../adr/workspace-layout/organize-products-as-workspace-packages.md) defines where new files belong and separates command composition from shared CLI behavior.

## Running something

```bash
crust demo                                  # two cheap read-only runs, end to end
crust run "add a /health endpoint" --activities plan # one Activity
crust run "add a /health endpoint" --lifecycle ship # through delivery
crust report                                # where the last run got to
crust sessions                              # what just happened
```

Every Activity the merged TOML registry defines can run on its own, and `run` executes any ordered subset of them:

```bash
crust run "<prompt>" --activities test,build,code-review
```

There is no separate code registry: a new keyed table registers an Activity. Listings group entries by first-declaring layer and sort names within each group. A name nothing registers is refused before anything spawns, with the available names.

Review findings return to the writer in a bounded [revision loop](../../docs/handoff.md#review-and-revision).

`outcome-review` and `code-review` take `--scope <ref|range>`, so committed work can be judged, and the repository's own checks run on their own with no Lifecycle at all:

```bash
crust run "the /health work" --activities code-review --scope main...HEAD
crust verify                                # change tasks, for what you changed
```

With a prompt file and a run id:

```bash
crust run --file requests/health.md --lifecycle ship --run-id a1b2c3d4
```

The request is inline text or the contents of `--file <path>`. A positional path stays text. Use repeatable `--import <source>` for earlier work: an issue, markdown document, earlier run id or pi conversation (session id or `.jsonl` path). At most one conversation is allowed; the first executing Activity must be a serial pi agent and branches from it. Imports need no request text and run before the first Activity on every Lifecycle or ad hoc chain. `--run-id` is optional on every workflow: given one, the run joins that session and each agent resumes its existing context window; omitted, a fresh id is minted and printed.

A run that stopped is picked up rather than restarted. `crust report` names the activity run it stopped at and prints the command that continues it:

```bash
crust run "<the original request>" --lifecycle ship --run-id a1b2c3d4 --resume
```

`--resume` works on every workflow and skips the activity runs already recorded successful for that session.

## Where to edit what

| Change                                                                        | File                                                      |
| ----------------------------------------------------------------------------- | --------------------------------------------------------- |
| What an Activity is told                                                      | `src/prompts/<activity>/{system.md,user.md}`              |
| Which model an Activity runs, what it may write                               | The machine's `crust.activities.toml`, or `pi-crust.toml` |
| What an Activity answers with, how often it may run again, whether it commits | `[activities.<name>]` in the chosen TOML layer            |
| Which repository commands run at `change`                                     | `pi-crust.toml`, under `[tasks.<name>]`                   |
| A Lifecycle's Stages and Activities                                           | `[lifecycles.<name>]` in the chosen TOML layer            |

Prompt directory resolution and validation are defined in [Prompts](docs/config.md#prompts).

Authored files and runtime files are kept apart on purpose: everything under `data/` is written by a run and is yours to read, never to edit.

The engine derives [output checks](docs/config.md#output-checks) from each Activity's envelope spec; they are not configuration fields.

## Execution history

Commit repository configuration, and keep traces and session transcripts out of Git. [Choose Where Run Data Lives](../../docs/choose-where-run-data-lives.md) covers the shared default and repository-local storage.

## The one prohibition

**Do not hand-edit a [run directory](../../docs/observability.md#where-a-runs-files-are), whether repository-grouped or an earlier flat run.** That is the run record: the exact prompts sent, the raw agent stream, the parsed envelopes, and the files agents handed each other. Editing it does not change what happened, it only makes the trace lie.

## Where to read more

The workspace's `docs/` directory carries the rest: [Install](../../docs/install.md) for setup, the [handoff reference](../../docs/handoff.md) for the envelope contract, and the [observability reference](../../docs/observability.md) for the trace tables. This CLI package ships its configuration reference under [docs/config.md](docs/config.md). The [pi-crust skill](../skills/skills/pi-crust/SKILL.md) holds the task cookbooks.
