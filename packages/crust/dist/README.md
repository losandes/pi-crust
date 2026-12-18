# pi-crust

Run a structured SDLC of observable, autonomous, optionally-unattended, specialist AI agents in your repo. Watch it run, ask it questions, and steer it in mid-flight in the terminal or with the included web app. Connect from anywhere on your network. Revisit past sessions, branch new ones, or dive into how it produced it's outcomes with SQLite traces, archived sessions files, and web design that pulls what's important to the foreground.

![A ship-outcome run in the pi-crust web app: one lane per Activity — plan, plan-comprehension, plan-readiness, build, outcome-review, code-review, gh-pull-request — with each Activity Run placed on a timeline, a success badge, and the run's cost, duration and token totals](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/ship-outcome.png)

*One unattended `ship-outcome` run implementing issue #213 in 1h 24m. The plan went through three rounds with two reviewers before anything was built, the build went through three rounds with two more, and the last Activity opened the pull request. Each lane names the model that Activity ran on.*

## Running one

**TL;DR:** the maintainer's everyday flow, which produces high-quality pull requests: file the work as an issue, edit the issue, then ship it from its own branch. [Getting the most out of it](#getting-the-most-out-of-it) explains why it works.

```sh
crust gh-issue "<the problem, in your words>"
# read and edit the issue it opens
git worktree add ../<repo>-<topic> -b <topic>
cd ../<repo>-<topic>
crust ship-outcome --import https://github.com/<owner>/<repo>/issues/<number>
```

## Getting Started

Install with:

- [Node](https://nodejs.org/en) (22.19.0 or later; bun is not required unless you install via the CONTRIBUTING.md route)
- [Pi](https://pi.dev): put `pi` on your `PATH` or set `PI_PATH`
- If you use GitHub, install the [GitHub CLI](https://cli.github.com) and run `gh auth login`

```sh
npm install -g @polyn/pi-crust
```

Cloning and linking `crust` from a runner worktree is the [contributor's path](https://github.com/losandes/pi-crust/blob/latest/CONTRIBUTING.md#running-your-clone-as-crust). Agents run through pi, which must be on your `PATH` (or named by `PI_PATH`).

The optional skills addon guides a developer through `crust` by intent; it does not install `crust`. Install it in Pi with the command below. [The addon's README](https://github.com/losandes/pi-crust/blob/latest/packages/skills/README.md) covers Claude Code and other hosts.

```sh
pi install npm:@polyn/pi-crust-skills
```

Then set up each repository from its root:

```sh
crust init      # writes pi-crust.toml when the repository has none
crust config    # every effective setting, and the file or variable it came from
```

- **Credentials** are read from the invoking environment, or from `.env` and `.env.local` in the nearest directory at or above where you run `crust` that holds either file. You need the key for each provider your models name. The package default model is `anthropic/claude-haiku-5-5`, which needs only `ANTHROPIC_API_KEY`. [Environment variables](packages/crust/docs/config.md#environment-variables-and-provenance) lists every variable pi-crust reads
- **Models** are usually a machine choice, made once for every repository in `~/.pi-crust/config/crust.activities.toml`
- **Repository commands**, such as lint and test, go under `[tasks.<name>]` in `pi-crust.toml`, so they run on the files an Activity changes before its work is accepted. The template declares none until you uncomment one

[Configuration](#configuration) covers the layers and repository settings; [Install](https://github.com/losandes/pi-crust/blob/latest/docs/install.md) covers setup and updates.

```bash
crust please                          # answer questions, get the command
# tune models once for all repositories in ~/.pi-crust/config/crust.activities.toml
crust help                            # every recipe and flag, plus the above
crust list                            # every Lifecycle and Activity this repo offers
crust ship "<...>"                    # from the problem to an open pull request
crust ship-plan --import '#<number>' # an issue that already carries a plan
crust run "<...>" --lifecycle bugfix  # a reported bug, from symptom to fix
crust run "<...>" --activities plan,test,build
crust run "<...>" --activities plan,build,outcome-review+code-review   # + runs at once
crust operator "<...>"                # it chooses the chain, then runs it
crust run "<...>" --activities code-review --scope apps/gateway
crust report <run-id>                 # where it got to, and what finishes it
crust join <run-id> <activity>        # talk to the agent that did that work, in its own session
```

A run states what governs it before any agent starts: the machine configuration in force, where its data goes, its trust level, and a link to watch it in the web app. Each Activity then names its model and session as it runs.

![The terminal after crust run -l ship: the run id, the prompt, the machine config and data directory in force, trust medium, a localhost watch link, then the request and identify Activities starting, with identify's model, session id, one tool call governed by the path policy, and its accepted IdentifyOutput](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/starting-a-run.png)

When it finishes, it reports how many Activity Runs passed, what it spent, where the trace is, and the pull request it opened.

![The pi-crust run complete box: status success, 12 of 12 Activity Runs passed, 18,557,371 tokens, $4.9242, the run id, the trace database path, the next command to run, and the pull request URL](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/run-completion.png)

Useful flags: `--scope` (a ref, a range, a directory, or a glob — what the judging Activities judge), `--commit false` (land nothing; committing is otherwise declared per Activity), `--resume` with `--run-id`, `--handoff specs/{session_id}` (move where this run's documents go), `--name "payments rewrite"` (a label shown instead of the lifecycle).

## Watching one

`crust observe` starts the web app over the shared trace database, listing every repository's runs. `crust observe --host` serves it on every interface, so a phone or a second machine can watch. See [observability](https://github.com/losandes/pi-crust/blob/latest/docs/observability.md#watching-a-run-from-another-machine).

![The sessions dashboard: five run cards, each showing the repository, branch, lifecycle, request, a per-Activity timeline, status, cost, duration and tokens, two of them still running](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/dashboard.png)

## Why

Four problems, none which is "write better code than a developer working with an agent directly".

**An agent follows a process differently every time.** You agree on plan, build, test, review — and then it is followed approximately. An Activity gets skipped because the change looked small; a suite is reported passing from a run three edits ago. Nothing stops it, because the process lives in prose that a model interprets.

**A claim and a fact are indistinguishable in prose.** "All 97 files are correct" reads the same whether anything was checked. Failures like these increase costs when we ship bugs to production.

**Authority asserted in a prompt is not authority.** "You are a reviewer; do not change code" is a sentence a model may ignore, and nobody finds out until it has.

**Working memory is fragile.** Everything an agent knows lives in a context window. Compaction eats it, a new session starts blind, and the thread gets rebuilt from `git log`.

### What it does not solve

**This is for work you walk away from.** It will not out-think an attended session, where you continualy steer the agent toward a desired outcome. It is not cheaper or faster. It keeps working on what you asked it to, and can explore what you ask it to from many different angles with just a few choices you make up front.

If you will always be at the keyboard, just run pi, claude, or whatever.

## How

**The sequence is a data structure, not an instruction.** A workflow is a list of Activity names folded by a function. A model cannot skip a stage, because the model is not doing the sequencing. Deterministic code runs the sequence, and calls specialist agents when it's their turn.

**Every claim is addressable.** Agents return typed envelopes, not prose, and the harness verifies them before accepting. A path claimed as changed must exist. An approval that ships blocking items is refused. The run reports how many changed paths no task matched without failing on that count. An agent that doesn't finish it's work is re-prompted rather than credited.

![The context tab of a build Activity Run, listing five passed output checks — artifacts_exist, files_non_empty, json_parses, diff_matches_claims with 65 checks, and tasks, where lint and test each ran two commands that exited 0](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/activity-context.png)

**Each stage reduces one named class of uncertainty**, and hands the next stage a context envelope that distinguishes what it established from what it decided, assumed, or could not answer. The receiving stage is the gate: it may accept, reject, or send the run backwards when evidence invalidates earlier work.

![The build, outcome-review and code-review lanes of a run: build runs once, both reviews run at the same time, build runs again to answer their findings, and both reviews rule again](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/code-and-outcome-reviews.png)

*`outcome-review` asks whether what was built is what was asked for; `code-review` judges it against the repository's conventions. They run concurrently, and their blocking findings go back to `build`, which must fix each one or dispute it with evidence before they rule again.*

The author and its judges deliberately remember different things, in a derivation of Google's [Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model) (EGM): an elephant that holds the context drafts, and goldfish reviewers without the earlier conversation judge. The planner is the elephant. It keeps one session across every revision round, so it revises knowing why it decided what it did. `plan-comprehension` and `plan-readiness` are the goldfish: neither has seen the planner's conversation. `plan-comprehension` is told everything it may know is in the plan, which tests whether the plan explains itself, and `plan-readiness` checks it against the repository it will run in.

It is EGM-ish rather than EGM, in three ways:

- **The goldfish remember their own earlier rounds.** EGM spawns fresh reviewers every round. pi-crust gives each reviewer one session per run, so in round two it sees the revised plan knowing what it raised in round one. It never sees the planner's reasoning
- **The harness settles the loop, not a person.** In EGM you resolve findings and approve the design. Here the planner must fix or dispute every blocking finding with evidence, the harness refuses a dispute of anything a check decides, and a finding raised twice with no new evidence stops the run for you
- **It applies past the plan.** `outcome-review` and `code-review` judge the build the same way, with no memory of the builder's conversation

![The plan lane runs for 20 minutes, then the plan-comprehension and plan-readiness lanes each run a short review; plan answers, and the reviewers rule again, three rounds in all](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/elephant-goldfish-model.png)

**Authority is placed where it can be enforced, and reported where it cannot.** A protected or gitignored path is refused before the tool call runs, because a secret that has been read cannot be unread — that is the one boundary pi-crust can enforce soundly, since a tool call belongs to the agent that made it. Everything else is observed afterwards and reported: `writes:` per agent is checked against the filesystem after every call, and what an Activity changed without reporting is named for you. Nothing is ever put back. A developer working in the same branch is indistinguishable from an agent in a diff, and guessing wrong destroys work that was never committed. The reviewer agent is still not allowed to fix what it was asked only to judge, and a commit carries only what the Activity was observed to change — never the rest of your working tree.

![The highlights tab of a plan Activity Run: a path-policy warning for a read of specs by bash, three questions the plan answered for itself, each with its reasoning, and the decisions it made with their justifications](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/activity-highlights.png)

*An Activity Run's highlights include the path policy verdicts, questions the agent answered for itself, decisions and assumptions it made, and the documents it produced.*

**State is external.** The trace database and the handoff directory outlive the session, so "where did this stop and why" is answered from data, by you or by an agent, hours later. It is resumable. You can branch from an Activity Run into a new session to steer into an alternate set of deliverables.

## What

### Lifecycles

A Lifecycle is a named sequence of Stages, and each Stage runs its Activities in series or at once. Seven ship with the package, in `packages/crust/src/config/crust.lifecycles.toml`; `crust list` shows them with any your machine or repository adds. `gh-issue`, `ship`, `ship-plan` and `ship-outcome` each have a command of the same name: `crust ship "<prompt>"` starts the same run as `crust run "<prompt>" --lifecycle ship`, and takes every other `crust run` flag. The rest are reached through `crust run --lifecycle`. Below, `→` separates Stages, `,` separates Activities that run in order, and `+` joins Activities that run at the same time.

| Lifecycle               | Runs                                                                                                                                 | For                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `ship`                  | `identify`, `plan` → `plan-comprehension` + `plan-readiness` → `build` → `outcome-review` + `code-review` → `gh-pull-request`        | A problem, from defining the outcome to an open pull request                                               |
| `ship-outcome`          | `plan` → `plan-comprehension` + `plan-readiness` → `build` → `outcome-review` + `code-review` → `gh-pull-request`                    | An outcome already written down, in the issue or document named with `--import`                            |
| `ship-plan`             | `build` → `outcome-review` + `code-review` → `gh-pull-request`                                                                       | A plan already written down, in the issue or document named with `--import`                                |
| `bugfix`                | `diagnose`, `plan` → `plan-comprehension` + `plan-readiness` → `build` → `outcome-review` + `code-review` → `gh-pull-request`        | A reported bug; reproducing it comes first and gates the rest                                              |
| `apply-review-feedback` | `triage-feedback`, `plan` → `plan-comprehension` + `plan-readiness` → `build` → `outcome-review` + `code-review` → `gh-pull-request` | A reviewed pull request's feedback, each comment checked against the code before anything is built from it |
| `de-risk`               | `identify` → `plan`, `build`                                                                                                         | Testing whether a concept is feasible by experimenting, without reviews or delivery                        |
| `gh-issue`              | `identify` → `gh-issue`                                                                                                              | Analysing a topic and filing it as a GitHub issue, changing nothing in the repository                      |

`--import <source>` brings earlier work into any run before the first Activity: an issue, markdown document, earlier run id or pi conversation (session id or `.jsonl` path). Repeat it for several sources, with at most one conversation; that conversation branches into the first executing pi agent Activity. The engine records one import step; Lifecycles never name it. Give request text as words or with `--file <path>`; text is optional with an import. Each review Stage sends its blocking findings back to the Activity that wrote what it judged, and the writer must fix or dispute each one before the reviewers rule again.

Start `apply-review-feedback` from a checkout of the reviewed pull request's branch with `crust run "Apply the review feedback on https://github.com/<owner>/<repo>/pull/<number>" --lifecycle apply-review-feedback`; it has no command of its own name and needs an authenticated `gh`. `triage-feedback` writes its triage as `identify.md` in the run's handoff directory, listing every review thread, review summary and conversation comment with a disposition and its evidence, and publishes nothing to the pull request. The run stops at `triage-feedback` when the pull request cannot be read, the checkout is not the pull request's branch or does not contain its head commit, the feedback cannot be read completely, or no feedback item is valid and in scope; in the last case the triage document still lists every item. Delivery pushes to that branch and updates that pull request, replacing its title and description. Name the pull request by URL: delivery reads a `#<number>` in the request as an issue to close.

### Activities

An Activity is named for the work and IS its agent. Its keyed TOML table configures who performs it and what it reports; adding an entry makes it runnable. See [Activity fields](packages/crust/docs/config.md#activities-planners-and-terminal-entries) and [output checks](packages/crust/docs/config.md#output-checks).

Any Activity can run on its own or in a chain you name with `--activities`, whether or not a Lifecycle uses it.

**Defining and planning the work.**

| Activity             | Purpose                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------- |
| `scout`              | Find and report where things live; change nothing                                                               |
| `identify`           | Turn a problem into an outcome with criteria anyone could check                                                 |
| `triage-feedback`    | Check every piece of a pull request's review feedback against the code; pass on only what is valid and in scope |
| `conceptualize`      | Decide what the solution must mean and do; choose no technology                                                 |
| `design`             | Give the logical architecture a physical shape here, observability included                                     |
| `ux-design`          | Specify an interface precisely enough to implement without inventing UX                                         |
| `plan`               | Turn a request into a plan the builder can implement without asking questions                                   |
| `plan-comprehension` | Report whether the plan explains itself to a reader who has not seen this project; change nothing               |
| `plan-readiness`     | Rule on whether the plan can be executed without deciding anything; change nothing                              |

**Building and judging the change.** Repository [tasks](packages/crust/docs/config.md#tasks) run on the files these Activities change.

| Activity         | Purpose                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| `diagnose`       | Reproduce the reported behaviour and name its cause, with evidence                                  |
| `test-tdd`       | Write the tests that would prove the request was implemented (before build); implement nothing else |
| `build`          | Implement the plan exactly; report every changed file in the envelope                               |
| `test`           | Write the tests that prove the request was implemented (after build); implement nothing else        |
| `outcome-review` | Confirm that what was built is what was asked for; change nothing                                   |
| `code-review`    | Judge the change against this repository's ratified conventions, through its own review skill       |

**Research, when the problem is that nobody knows yet.** Each discipline establishes what is true in its own subject and decides nothing — "find out" and "decide" are different jobs, and a stage asked to do both will quietly do the second while appearing to do the first.

| Activity             | Purpose                                                     |
| -------------------- | ----------------------------------------------------------- |
| `technical-research` | Establish what is technically true, feasible, and evidenced |
| `domain-research`    | Model the domain and the rules that actually govern it      |
| `security-research`  | Establish how this could fail, be misused, or be attacked   |
| `data-research`      | Establish what the data can show, and what it cannot        |

**Delivering the result.**

| Activity          | Purpose                                                                               |
| ----------------- | ------------------------------------------------------------------------------------- |
| `gh-issue`        | Open one GitHub issue carrying the chain's findings; change nothing in the repository |
| `gh-pull-request` | Push the run's branch and open or update one GitHub pull request describing it        |

`gh-pull-request` is a terminal Activity: it may only come last, and it runs once after the chain and its review loops settle.

Two more are **Planners** rather than Activities: `operator` chooses the smallest chain of Activities that can produce the outcome and runs it in the same trace, and `triage` chooses the same chain and hands it back as a command. A Lifecycle cannot name either — they are what chooses a Lifecycle — and configuration can tune them but never add a third.

### Inspecting an Activity Run

Opening an Activity Run shows what the agent was thinking, turn by turn, and every tool call it made, with the duration of each.

![The chat tab of a build Activity Run, showing its thinking at turns 93 and 99 with timestamps](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/thinking-dialog.png)

![The events tab: timestamped tool calls and narration, each with its duration](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/activity-events.png)

### Getting the most out of it

**Settle the outcome in an issue, then ship it.** The flow in the [TL;DR](#running-one) splits the work at the point where your judgement is cheapest to apply:

1. `crust gh-issue` runs `identify`, then opens one issue whose body is identify's document — the outcome and the criteria anyone could check — between `> _Handoff: Identify_` and `> _End of handoffs_` markers. It labels the issue `identify`, after the Activity whose document the body carries, creating that label when the repository has none of that name. It changes nothing in the repository
2. You read and edit that issue. Correcting an outcome here costs one edit; correcting it after a build costs a review loop. Keep the markers, because the next run splits the body at them
3. `git worktree add ... -b <topic>` gives the run its own branch without disturbing your checkout. Delivery refuses to push from the base branch and does not create a branch for you
4. `crust ship-outcome --import <issue URL>` imports the issue and hands identify's document to `plan`, so the run starts from the outcome you approved: plan, plan reviews, build, build reviews, pull request

**Match the chain to the uncertainty.** `ship` is deliberately expensive: it buys success criteria written before anyone plans, a plan two reviewers have ruled on before anyone builds, and reviewers with something other than their own opinion to rule against. Work whose shape you already know does not need that: `ship-outcome` and `ship-plan` start from what an issue already says, and `--activities` runs only the stages you name.

![A ship-plan run: build runs four times, outcome-review and code-review rule four times, and gh-pull-request opens the pull request, in 15m 15s for $3.69](https://raw.githubusercontent.com/losandes/pi-crust/latest/docs/images/ship-plan.png)

*Issue #218 already carried a plan, so `ship-plan` skipped planning and got right to implementation.*

**Decide when a run waits for you.** `crust resume <run-id> --decision approve` keeps going; `crust resume <run-id> --decision answer "<text>"` keeps going using your context; `crust resume <run-id> --decision reject "<text>"` revises before continuing at escalated, plan and acceptance waits; `crust resume <run-id> --decision end` ends the run and records it as `stopped`; add `--status success|fail|stopped` to record a different final status. `--status` is accepted only with `--decision end`, and ending a run starts no further Activity and delivers nothing, whichever status is recorded. Reject text is optional at escalated waits and required at plan and acceptance waits. The acceptance wait names the activity that revises; reject is unavailable when none can be named. A delivery wait refuses reject and instead accepts plain `crust resume <run-id>` to retry delivery, or `end` to stop.

`resume`, `message`, `ask` and `amend` accept trailing words or `--file <path>`, never both. Resume text and amendments are appended to the attributed steering record every later Activity reads. `crust message <run-id> "<text>"` reaches only the agent working now and is refused when none is live.

**Ask the agent that did the work.** `crust join <run-id> <activity>` opens that Activity's own pi session interactively, with its whole conversation loaded — every turn, tool call and revision round it ran. Instead of reverse-engineering a decision from the diff or the trace, ask the planner why it chose that approach, ask the reviewer what it would need to see to approve, or ask the builder to explain a change before you accept it. It joins the latest run of that Activity, and refuses while the run is still going.

**Read the plan before the build runs.** `crust run "<...>" --activities plan` then `crust run "<...>" --run-id <id> --activities build` is cheaper than discovering a bad plan at review.

**Declare your [tasks](packages/crust/docs/config.md#tasks).** Supply real repository verification commands before relying on a run's checks; [the example below](#pi-crusttoml) shows change and delivery tasks.

**Expect it to stop.** Waiting is a state, not a failure. So is a regression. A run that stops and tells you why has done its job better than one that guessed. You can override this with `--trust-level 100` (or `--trust-level high`), in which case it will use it's judgement and tell you what decisions it made on your behalf at the end of each Activity.

## Configuration

Every command reads three TOML layers. A later layer overrides an earlier one field by field, and an array replaces the earlier array whole.

| Layer      | Location                                   | Holds                                                                        |
| ---------- | ------------------------------------------ | ---------------------------------------------------------------------------- |
| Package    | `runtime/config/` in the installed package | The shipped Activities, Lifecycles and defaults                              |
| Machine    | `~/.pi-crust/config/`                      | Your choices for every repository on this machine, such as models and themes |
| Repository | `pi-crust.toml` at the repository root     | Tasks, and anything this repository needs to differ                          |

`crust config` prints effective settings and their sources. The [configuration reference](packages/crust/docs/config.md#layers-and-precedence) defines file names, accepted keys and flag/environment precedence.

### `crust init`

Installation changes nothing at the machine level; `crust init` alone sets it up. It creates a missing `pi-crust.toml`, keeps the template-owned `.env.pi-crust.example` current, and preserves existing repository configuration and run history. Copy relevant variables from the example into `.env` or `.env.local`; `crust` never reads the example itself.

When the machine configuration location is absent, setup asks for the machine directory (default `$HOME/.pi-crust`) and whether to copy inert examples (default yes). Declining examples creates an empty `config/` directory. If `CRUST_MACHINE_CONFIG` names an absent location, only the copy question is asked. `--yes` takes defaults without reading input and is required without a terminal; `CRUST_SKIP_MACHINE_CONFIG=true` or `1` skips the machine level. `false`, `0`, blank or unset allows setup; letter case and matching surrounding quotes are ignored, and any other value stops init before writing. A non-default machine directory requires both `CRUST_MACHINE_CONFIG=<directory>/config` and `CRUST_DATA_DIR=<directory>/data` from then on, in the invoking environment or `.env` or `.env.local`; setup prints absolute values.

Setup never adds to, replaces or removes anything in an existing machine configuration directory. If yours already existed, copy examples by hand from `<pi-crust>/templates/machine/config/`; the CLI package directory `<pi-crust>` is `packages/crust` in a checkout and `$(npm root -g)/@polyn/pi-crust` for a global npm install. Examples are inert until copied to an active name. `crust update` repeats repository setup only; `crust init --refresh` still performs first machine setup when needed. See [Install](https://github.com/losandes/pi-crust/blob/latest/docs/install.md#reinstall-or-refresh) for compatibility flags and older installations.

The trace database and session directories default to `~/.pi-crust/data/`, shared across repositories. Use [`defaults.data_dir`](packages/crust/docs/config.md#the-primary_worktree-token) to choose another location, including repository-local storage.

### `pi-crust.toml`

The template is comments only, so it parses to an empty document. A repository adds its tasks and the settings that differ from the other layers:

```toml
[tasks.lint]
when = [{ on = "change" }]
match = ["**/*.ts", "**/*.tsx"]
run = "<your lint command> {{changed_paths}}"

[tasks.verify-all]
when = [{ on = "deliver" }]
run = "<your full verification command>"

[activities.build]
attempts = 3

[terminal.gh-pull-request]
delivery = { base = "develop", draft = true }

[lifecycles.quick]
description = "Plan and build."
stages = [
  { name = "work", serial = ["plan", "build"] },
]
```

A task runs on one of four triggers: `on = "change"` after an Activity changes files that match, `on = "deliver"` once before the branch is delivered, and `before` or `after` a named Activity's Stage. A failing `change` task goes back to the Activity whose change it judged. `crust verify` runs the `change` tasks over your working tree without starting an agent. Tasks are accepted only in `pi-crust.toml`.

`pi-crust.toml` and `.env*` files are protected by default: an Activity's attempt to read or write them is refused before the tool call runs, so it cannot rewrite the tasks that judge it or read your credentials. Matching paths inside a `bash` command is best-effort.

### Models

Write every model as `provider/model-id`, as `pi --list-models` lists it. Set one default, then override the Activities where a different model earns its cost:

```toml
# ~/.pi-crust/config/crust.config.toml
[defaults]
model = "anthropic/claude-opus-5-5"
thinking = "high"
```

```toml
# ~/.pi-crust/config/crust.activities.toml
[activities.build]
model = "openai/gpt-6.1-sol"
```

The entry keeps everything else the package declares for it.

To change a model or thinking level for one run without touching configuration, pass `--model` (`-m`) once, with a comma-separated `<activity>=<model>@<thinking>` entry per Activity. Either half may be left out: `code-review=@xhigh` keeps that Activity's model and raises only its thinking level.

```sh
crust run "add a /health endpoint" --lifecycle ship -m build=openai/gpt-6.1-sol@high,code-review=@xhigh
```

The full reference, including every field, write boundaries, path protection, prompts and the trust dial, is [configuration reference](packages/crust/docs/config.md).

## License

pi-crust is released under the [MIT License](LICENSE).
