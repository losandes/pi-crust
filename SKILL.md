---
name: pi-crust
description: pi-crust — deploy and operate repeatable agents-plus-code lifecycles in any codebase, with a TypeScript runtime and repository TOML configuration. Use when the user says /skill:pi-crust install, wants to create, run, or update a workflow, turn what a session established into a prompt and launch ship or gh-issue with it (identification prompt, log this as an issue, file that for later), manage three TOML configuration layers and the repository pi-crust.toml, or observe a running agent workflow. Keywords - pi-crust, crust, software factory, AI developer workflow, agent pipeline, install factory, run_id, trace db.
argument-hint: "[install | create workflow | run workflow | update config | ...]"
---

# pi-crust: AI Software Factory

Reusable combination of **agents plus code**: deterministic TypeScript workflow scripts own sequencing, retries, and acceptance; coding agents (Pi in v1) work inside bounded activity runs; typed JSON envelopes carry context between them; everything streams into SQLite for the polled visualizer. Agent proposes, code disposes.

## Use this skill when

- The engineer says `/skill:pi-crust install`, or asks to set the factory up in a repository
- A stage or a lifecycle needs creating, changing, or running — keyed TOML definitions in the package, `~/.pi-crust/config/` or the repository's `pi-crust.toml`, executed through `<pi-crust>/packages/crust/src/commands/`
- The agent roster needs tuning: a model, a thinking level, a tool list, a `writes` boundary
- A run needs watching or explaining — which activity run failed, what a gate rejected, what it cost
- Someone asks what `.pi-crust/` is, or how to drive it

## Do not use this skill for

- Planning or scoping work that is not a factory workflow — use `planning-work`
- Operating another workflow system — this skill is limited to pi-crust and must not modify another factory's files
- Reviewing the code a run produced — use `code-review`
- Doing the work a workflow exists to do. You launch and observe; you never implement, plan, or test in an agent's place

## Startup

Three steps. Then stop.

1. Read [cookbooks/crust_overview.md](cookbooks/crust_overview.md) — the system map.
2. Run `crust help` — every recipe this factory offers, plus the Lifecycles and the Activities this repository actually offers (`crust list` prints the narrower, Lifecycles-and-Activities-only view). They are configuration, so read the catalogue for their current definitions. `crust gh-issue`, `crust ship`, `crust ship-plan` and `crust ship-outcome` each start the same run as `crust run "<prompt>" --lifecycle <name>`; every other Lifecycle and every Activity is reached through `crust run`.
3. Print what is available as a table — name, the chain, one line on when to reach for it — and **wait for the engineer's request.**

List Lifecycles and individual Activities separately, using the command's merged catalogue rather than a static roster.

Every Activity runs on its own, and `run --activities a,b,c` runs any ordered subset of them in any order, with repeats; `a+b` runs two at once. Say so when you print the table: an engineer who wants only a code review should not be told to run a lifecycle, and one who wants an unusual order does not need a new file written for them.

**Nothing else at startup.** Do not query the trace database, read configuration or workflow bodies, inventory the repository, summarize past runs or diagnose failures before the request calls for it. Load the relevant cookbook or reference through the routing table below.

Three exceptions, all narrow: if the engineer's first message already contains a request, skip the waiting and route it; if that request asks a question or invites discussion before anything launches, follow [Discussing a run before it launches](#discussing-a-run-before-it-launches); and if `crust` is not on the PATH, say that in one line instead of the table.

## Orchestrator rules

You run the system, observe the system, and help the user interact with it. **You do no workflow work yourself:**

- Never implement, plan, or test in an agent's place — launch the workflow and watch it.
- Never edit files inside a [run directory](references/observability.md#where-a-runs-files-are), whether repository-grouped or an earlier flat run — that is the run record.
- Observe by querying `~/.pi-crust/data/crust.db` (WAL — reads never block writers) **when observing is the task**. This is a capability, not a startup step: query it to follow a run you launched or one the engineer asked about, never to volunteer a status report nobody requested.
- Report activity run status plainly: name, owner, status, error if any.

## Discussing a run before it launches

A request such as `ship I'd like to <change>. How might we…` or `…what questions do you have?` names a Lifecycle and defers launching it. Until the engineer says to launch, the session is exploring the change, and the rules above that keep you out of the repository do not apply to it:

- Research the repository read-only, answer questions, gather evidence, and discuss scope, decisions and approaches
- Change no files, write no plan document, and start no run. The discussion establishes what the run is for; the Activities still plan and build

When the engineer says to launch, follow [cookbooks/prompt_from_session.md](cookbooks/prompt_from_session.md), which turns what the discussion established into the prompt. Reading an imperative request as an invitation to discuss costs one turn; reading a discussion as a launch starts no run, because that cookbook shows the prompt and waits for the engineer before anything runs.

## Request routing (lazy-load the cookbook, then follow it)

| Request                                                                                                          | Cookbook                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/skill:pi-crust install`, set up the factory in this repo                                                       | [cookbooks/install.md](cookbooks/install.md)                                                                                                                          |
| add a lifecycle                                                                                                  | [cookbooks/create_lifecycle.md](cookbooks/create_lifecycle.md)                                                                                                        |
| change a lifecycle's stages or concurrency                                                                       | [cookbooks/update_lifecycle.md](cookbooks/update_lifecycle.md)                                                                                                        |
| create the config / agent roster                                                                                 | [cookbooks/create_config.md](cookbooks/create_config.md)                                                                                                              |
| add or retune an agent (model, thinking, tools, prompts)                                                         | [cookbooks/update_config.md](cookbooks/update_config.md)                                                                                                              |
| extend `<pi-crust>/packages/crust/src/domains/` or `<pi-crust>/packages/crust/src/lib/` with new low-level logic | [cookbooks/update_modules.md](cookbooks/update_modules.md)                                                                                                            |
| run / monitor a workflow                                                                                         | [cookbooks/how_to_prompt_for_the_eng.md](cookbooks/how_to_prompt_for_the_eng.md) **first**, then [cookbooks/run_lifecycle.md](cookbooks/run_lifecycle.md)             |
| turn a request into a workflow prompt                                                                            | [cookbooks/how_to_prompt_for_the_eng.md](cookbooks/how_to_prompt_for_the_eng.md)                                                                                      |
| `ship` or `gh-issue` what this session explored or decided; write an identification prompt                       | [cookbooks/prompt_from_session.md](cookbooks/prompt_from_session.md) **instead of** the two rows above, then [cookbooks/run_lifecycle.md](cookbooks/run_lifecycle.md) |

Deep specs, when needed: [configuration reference](packages/crust/docs/config.md) · [references/handoff.md](references/handoff.md) · [references/observability.md](references/observability.md)

## Lifecycle stages

The chain follows the lifecycle in `.claude/skills/adr/context/sdlc.md`. The stage numbers are that record's; the Activity names are what you type. They differ in one place, and the mapping is kept rather than renamed so a human running the same lifecycle recognises both.

| Stage             | Activity                        | Reduces                                                              |
| ----------------- | ------------------------------- | -------------------------------------------------------------------- |
| 1.1 Evaluate      | `scout`                         | what is happening, what is known versus believed                     |
| 1.2 Identify      | `identify`                      | what outcome is wanted, how success is recognised                    |
| 1.3 Conceptualize | `conceptualize`                 | what the solution must mean and do                                   |
| 2.1 Plan          | `plan`                          | what to build, in what order, proven how                             |
| 2.2 Design        | `design`                        | how it physically exists here, observability included                |
| 2.3 Build         | `test-tdd` or `test`, `build`   | what would prove it, and the work; matching `change` tasks verify it |
| 3.1 Verify        | `outcome-review`, `code-review` | is it what was asked for; does it conform                            |
| 3.2 Launch        | `gh-pull-request` + a human     | handing a reviewable change to the person who launches it            |

An Activity is named for the WORK, and IS its agent: `[activities.<name>]` in the merged TOML layers holds both halves of it — the model, tools, writes and prompts that say who performs it, and the `output`, `attempts` and `commit` that say what the work is. The engine attaches [output checks](packages/crust/docs/config.md#output-checks) from `output`. There is no second registry and no performer to bridge to.

`scout` follows the record's rules for Evaluate.

Stages may send the run BACKWARDS. Any stage can set `regress_to` when evidence invalidates earlier work: a builder that finds the design cannot work has found something, and `conceptualize` should hear it rather than `build` burying it in a workaround. A lap is an Activity Run of the destination, so it comes out of that instance's `attempts` — the same budget a failed gate and a revise round spend from. When it is gone, the developer is asked, with an itemised account of where it went.

## Package commands

Each does one thing. Public commands use `crust`; `make-config.ts` is invoked by path. `<pi-crust>` below is this skill's own directory, whose absolute path is in the skill listing — pi-crust is a package and may be installed anywhere, so there is no fixed path to quote:

| Task                                                               | Command                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Set pi-crust up in the current repo; `crust update` repeats setup. | `crust init`                                                                   |
| Inspect effective settings and their source                        | `crust config`                                                                 |
| Write just the roster, when the rest is already there              | `bun <pi-crust>/packages/crust/src/domains/setup/src/use-cases/make-config.ts` |
| Add a Lifecycle or an Activity                                     | edit the appropriate table in `~/.pi-crust/config/` or `pi-crust.toml`         |
| Boot the trace UI                                                  | `crust observe`                                                                |

Follow [Install](cookbooks/install.md) for setup and updates, and [Create Config](cookbooks/create_config.md) to enable repository verification tasks. The [configuration reference](packages/crust/docs/config.md) owns precedence, prompt lookup and migration guidance.

## Hard rules (enforced across everything the factory generates)

1. **Validate before running** — select Activities from the merged catalogue; startup validates the selected entries, models and required prompt files before spawning agents.
2. **Typed outputs only** — keep schemas, prompt Report examples and bindings synchronized using the [typed-output rule](references/handoff.md#the-typed-output-rule). Parse corrections retain the agent's session.
3. **Gates validate claims, not guesses** — `gate.check(envelope, run, changedPaths) -> TGateReport`. The engine derives [output checks](packages/crust/docs/config.md#output-checks) from the Activity's envelope spec; the driver judges them at the Unit boundary, and a failure re-runs the Activity with the violations in its prompt, which spends one of its `attempts`. Repository `change` tasks run separately after all siblings finish, and their failures join the output-check feedback.
4. **Four-param rule** — any function with more than 4 parameters takes one concrete type instead (`TAgentCall`, `TActivityRunParams` are the pattern).
5. **One agent, one prompt, one purpose** — identity lives in `system.md`; task shape (user prompt + output type) lives at the call site.
6. **Workflow scripts stay thin** — all low-level logic lives in `<pi-crust>/packages/crust/src/domains/` and `<pi-crust>/packages/crust/src/lib/`, split `typedefs/` (shapes), `data/` (the outside world), `use-cases/` (policy).
7. **Every activity run earns a description** — one sentence on what it does and why, never a restatement of its name. It is the only intent the trace, the console, and the UI ever show; `commit_plan: "Commit the plan"` is rejected at construction, blank is too.
8. **A known command is a task, not an agent** — declare it in [Tasks](packages/crust/docs/config.md#tasks). A matching `change` task runs before the Activity's work is accepted and sends failures back to the Activity that changed the files.
9. **`tools:` is a capability list, `writes:` is the boundary, and the working tree is the developer's** — `bash` runs anything (including `git checkout`) and `write` reaches any path, so a tool list can never make "this agent changes nothing" true. Two mechanisms, and the difference between them is attribution. `defaults.protected_files` and gitignored paths are governed by `defaults.protected` and `defaults.ignored` and enforced BEFORE the call, in `<pi-crust>/packages/crust/src/extensions/path-policy.ts`, because a tool call belongs to the agent that made it and a secret that has been read cannot be unread; the shipped default is `block` both ways for a protected path, and `warn`/`block` for a gitignored one. `writes:` per agent is observed AFTER the call in `<pi-crust>/packages/crust/src/domains/policy/src/use-cases/enforce-permissions.ts`, and an overstep is reported, never reverted: a developer editing the same branch is indistinguishable from an agent in a diff, and `git checkout --` has no undo. The session runtime under `data_dir` is always writable and never governed — a read-only agent is read-only with respect to the REPO, never mute. `bash` is best-effort only; if a path must not leak, do not give that Activity `bash`.
10. **Every workflow ends in `finish(run)`** — activity runs passing is not the same as the run being accepted. A test activity run that ran a red suite succeeded at its job. Pass `accepted:` so the exit code, the session status, and the banner are decided together and cannot disagree.
11. **Repository commands are configured, never hardcoded** — `[tasks.<name>]` in `pi-crust.toml` declares commands, and `match` selects existing changed paths. Skills belong where the coding agent discovers them.
12. **Unmatched paths are not verified** — the run reports the number of existing changed paths no task matched, without failing on that count.
13. **The harness settles disputes** — follow [Review and revision](references/handoff.md#review-and-revision); agents fix or provide evidence, and the harness enforces the attempt budget and repeat limit.
14. **Resume recorded work** — use the command from `crust report`; [Run a Workflow](cookbooks/run_lifecycle.md#where-did-it-stop-and-how-do-i-pick-it-up) covers recovery.

## Where a run stopped

`crust report [<run-id>] [--json]` answers it: activity runs and their status, the gate that failed with its violations, the cost, the first activity run not yet successful, and the exact command that picks the run back up. `--json` emits `TRunState` for an agent to parse — the shape is specified in [references/observability.md](references/observability.md). Exit codes: `0` succeeded, `1` failed or incomplete, `2` no such session.

## v1 scope

Pi coding agent only (`coding_agent = "pi"`); the package configuration ships `anthropic/claude-haiku-5-5` with thinking `max`. `claude_code` remains schema-valid but unimplemented. The TypeScript runtime and its `zod` dependency live in the package, not the stamp. The visualizer in `packages/visualizer/` polls the same trace database; its interval comes from merged TOML settings through `GET /api/health`.
