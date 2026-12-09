# pi-crust Overview

The system map the orchestrator reads on startup: the package, the repository file, and the cookbook to load next.

## What pi-crust is

pi-crust builds repeatable **agents plus code** workflows. Deterministic TypeScript owns sequencing, retries and acceptance; agents work inside bounded Activity Runs. A `run_id` identifies the same run in the trace, session directories and visualizer.

Your job as orchestrator is to run and observe the system and help the engineer interact with it, not do the work inside its workflow.

## Package layout

Runtime code, default configuration and shipped prompts stay in the package. This directory tree shows their homes:

```text
<pi-crust>/
├── packages/crust/src/
│   ├── cli.ts                    crust: definitions dispatch to bun processes
│   ├── commands/                 Command programs and their tests
│   ├── config/
│   │   ├── crust.config.toml     Defaults, polling, ports and added themes
│   │   ├── crust.activities.toml Activity, Planner and terminal tables
│   │   └── crust.lifecycles.toml Ordered lifecycle stages
│   ├── domains/                  Capability-owned logic
│   ├── lib/                      Contracts, system and terminal primitives
│   ├── prompts/                  One directory per prompt pair
│   ├── extensions/               Package path-policy adapter
│   └── testing/                  Shared test fixtures
├── packages/visualizer/              Trace API and browser UI
├── packages/crust/templates/
│   ├── machine/config/           Machine TOML examples
│   └── project/pi-crust.toml     Comment-only repository template
├── cookbooks/                    Task procedures
├── packages/crust/docs/config.md Configuration reference
└── references/                   Handoff and trace contracts
```

Each domain exposes `index.ts` over `src/{data,typedefs,use-cases}`. Cross-domain production imports use that index, not another domain's private source directory.

## Repository layout

Setup creates `pi-crust.toml`, the repository's pi-crust configuration file, when absent. Runs create `crust.db`, [repository-grouped session directories](../references/observability.md#where-a-runs-files-are) and command logs under `~/.pi-crust/data/` by default, shared across repositories.

Use [Install](install.md) for setup and updates, and the [configuration reference](../packages/crust/docs/config.md) for layer precedence, prompt locations and model defaults. Keep execution history intact during configuration changes.

## The activity run model

Every run is a sequence of **activity runs**, each one `await activity run(activityRunParams({...}), body)`. Three kinds, three swim lanes:

- **engineer** — the human lane; today the system-input activity run (who asked, and for what).
- **agent** — `callAgent(run, ph, {...})`: prompt in → typed envelope out → gates verified.
- **code** — deterministic Activities that stand alone (git commit, quality blocks, change capture). Never buried inside an agent activity run.

**Success must be earned — every activity run defaults to `fail`.** A clean exit flips it to success; agent activity runs additionally require the envelope to parse and all gates to come back green. A throw keeps it failed, records an error event, and aborts the run. A failed gate is not a throw while the Activity has budget: it runs again, as its own Activity Run, against its `attempts`.

## The Activity model

An **Activity** is a discrete unit of work and the agent that performs it. Its `[activities.<name>]` table configures the model, tools, write boundary, prompts, output contract, attempt budget and commit permission. A Lifecycle names these entries in ordered Stages; `crust list` shows the merged catalogue. See [Activity fields](../packages/crust/docs/config.md#activities-planners-and-terminal-entries) for the schema.

Three things are NOT Activities, deliberately:

- **The Planners** — `operator`, `triage`, and the Composer. They decide what happens and perform none of it, they are a closed set in code, and a Lifecycle cannot name one. Configuration tunes their model, tools, writes and prompts under `[planners.<name>]`.
- **Repository tasks** — a command declared under `[tasks.<name>]` in `pi-crust.toml` runs at `change` when it selects paths the Activity changed. A failure goes back to the Activity that changed them.
- **Delivery** — an Activity with `commit = true` lands its own change once its gates pass, so granularity follows the chain. `--commit false` turns it off for a whole run; there is no flag that turns it on.

Reviewers send blocking findings back to the writer through a bounded [revision loop](../references/handoff.md#review-and-revision).

## Envelopes

Agents write handoff documents and return a final JSON envelope. The harness validates and persists that response before handing context to the next Activity. The [handoff reference](../references/handoff.md) defines the channels, schemas and persistence contract.

## Running a workflow

```bash
crust run "add a /health endpoint" --activities plan
crust run --file requests/health.md --lifecycle ship --run-id a1b2c3d4
crust run "the /health work" --activities outcome-review+code-review
```

Give request text inline or with `--file <path>`. Name earlier work with repeatable `--import <source>`; an import permits an empty request. `--run-id` is optional on every workflow: given one, the run joins that session (same dirs, same `context_handoff/`, agents resume their existing context windows); omitted, a fresh id is minted and printed.

A run that stopped is picked up, not restarted:

```bash
crust report                      # where did the last run stop?
crust run "<the original request>" --lifecycle ship --run-id a1b2c3d4 --resume
```

Follow the command printed by `crust report`; [Run a Workflow](run_lifecycle.md#where-did-it-stop-and-how-do-i-pick-it-up) covers recovery and resume constraints.

## When you have finished reading this

Return to the skill's [Startup](../SKILL.md#startup) steps. Load further documentation only when the engineer's request calls for it.

## Where to go next

The skill's [request routing table](../SKILL.md#request-routing-lazy-load-the-cookbook-then-follow-it) selects the cookbook. Detailed contracts live in [configuration](../packages/crust/docs/config.md), [handoff](../references/handoff.md) and [observability](../references/observability.md).
