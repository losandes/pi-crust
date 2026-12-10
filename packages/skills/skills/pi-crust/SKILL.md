---
name: pi-crust
description: Guides a developer through pi-crust by intent and teaches the crust command line as it goes - setting pi-crust up in a repository, choosing a Lifecycle, preparing the request text, launching a run, watching it, steering or recovering it, configuring Lifecycles, Activities and repository tasks, and housekeeping. Use when the developer mentions pi-crust or crust, asks to ship, plan, review, research or file work through a Lifecycle or an Activity, asks how a run is going or why it stopped, wants to resume, message, amend, join or end a run, or asks what crust offers in this repository. Shows every crust command before running it and starts nothing the developer only asked to discuss.
compatibility: Requires the crust command line on PATH and a host that can run shell commands and read files.
---

# pi-crust

pi-crust runs repeatable Lifecycles of coding agents in a repository. Deterministic code owns the order of the work, the retries and what counts as accepted, and each agent works inside one bounded Activity. The `crust` command line is the whole interface. This skill teaches it: route the developer's intent to a command, show the command, run it when authorized, and report what happened.

A **Lifecycle** is an ordered list of Stages, and a Stage runs its **Activities** one after another or at once. A **planner** chooses a chain of Activities and is not one itself. A **terminal Activity** delivers the result at the end of a Lifecycle. A **run** is one execution, known by its run identifier.

## Use this skill when

- The developer mentions pi-crust or `crust`, or asks what it offers in this repository
- A change, a question or an issue is to go through a Lifecycle or an Activity, such as shipping, planning, reviewing, researching or filing
- pi-crust is to be set up or refreshed in a repository, or its Lifecycles, Activities, models or repository tasks are to be configured
- A run is to be watched, explained, steered, resumed, amended, joined or ended
- Old runs are to be forgotten

## Do not use this skill for

- Doing the work a run exists to do. This skill launches and observes runs and never plans, implements, tests or reviews in an Activity's place
- Changing pi-crust's own source code or shipped prompts. That is contributor work, documented in the pi-crust repository
- Operating a different tool that runs coding agents, or editing that tool's files
- Reviewing code by hand. Offer the review Activities the catalogue lists instead

## Startup

Complete these steps in order, once per session, before any other `crust` command. Show each command as [Show the command](#show-the-command) requires. A step that passed in an earlier session has not passed in this one.

1. **Find the command.** Ask the host's command lookup whether `crust` exists, for example with `command -v crust`. When it is not found, say so, load [cookbooks/get-started.md](cookbooks/get-started.md) and explain the installation choices. Run no `crust` command and install nothing.
2. **Read the version.** Run `crust --version` and compare the result with the supported versions below. When it is outside them, name the installed version and the supported versions, load [cookbooks/get-started.md](cookbooks/get-started.md) and explain the compatible installation choices. Do not run `crust doctor --json` or `crust list --json`, do not guess at other commands, and install nothing.
3. **Inspect the setup.** Only when the version is supported, run `crust doctor --json`.
4. **Check the schema version.** Read `schema_version` from the response. When it is not the supported discovery schema version below, stop and report that this skill does not support that version. Do not fall back to reading human-readable output.
5. **Decide from the fields, not from the exit status.** Exit status `0` means only that the inspection ran. When `repository.initialized` is false, pi-crust has not been set up in this repository. When `config.valid` is false, the configuration needs repair, and `config.errors` says why. In either case, say what the response reported and load [cookbooks/get-started.md](cookbooks/get-started.md) before launching anything. When `repository.detected` is false, say that this is not a Git repository and ask where the developer means to work. When only `machine.present` is false, say once that the machine level has not been set up, and continue. Exit status `1` still carries a response to read. Exit status `2` is a usage error and carries none.

| Compatibility                      | Value            |
| ---------------------------------- | ---------------- |
| Supported `crust` versions         | `>=0.2.0 <1.0.0` |
| Supported discovery schema version | `1`              |

The supported versions are a semantic-version range: at least the first version and below the second.

Do nothing else at startup. Do not list past runs, read configuration or load a cookbook that the request has not called for.

## Reading the request

- A request that begins with a `crust` command name selects that command. `ship add rate limiting` is handled as the developer typing `crust ship 'add rate limiting'` in a terminal, with the remaining words as the request text. The cookbook for that command still applies.
- Any other request is intent. Route it with the table under [Routing](#routing). The developer does not have to name a Lifecycle.
- A request that asks a question or invites discussion launches nothing, even when it begins with a command name. `ship: I'd like to add rate limiting. How might we approach it?` is a discussion.
- When no request is given, complete Startup, say what this repository offers from the live catalogue, and ask what the developer wants.

## Show the command

This rule binds every cookbook, including Startup and read-only checks. For every `crust` operation:

1. **Show it before running it.** First send the developer a message containing the exact command in a fenced `sh` block they can copy, with one sentence that says what it does. Only after that message may you request its execution. Including a command in an execution request or showing it afterwards does not count; version, setup, catalogue and help checks are not exempt.
2. **Show the command that runs.** Quote arguments so the shell passes them as written: single quotes around plain text, and a quoted heredoc for text that contains quotes, backticks or line breaks. Never show one command and run another.
3. **Show both forms when they differ.** When the form that runs is not what a person would type, because it runs in the background, captures output or uses a JSON form, show both and label them `Runs here` and `In your terminal`.
4. **Never show a credential.** Do not print the value of a token, a key or a secret, and do not print the contents of an environment file.
5. **Report afterwards.** Give the result, the run identifier when there is one, and the command that continues from there.
6. **Collect a multi-step operation.** After an operation of several commands, list them once, in order, as a sequence the developer can repeat without this skill. Do not repeat the explanations.
7. **State a short form's general equivalent once per session.** `crust ship '<request>'` starts the same run as `crust run '<request>' --lifecycle ship`, and the same holds for `crust gh-issue`, `crust ship-plan` and `crust ship-outcome`. Every other Lifecycle and every Activity is reached through `crust run`.

## Authorization

- Showing a command is not approval to run it. Run a command when the developer's request calls for that operation. Otherwise show it and wait.
- A request to explore, to discuss or to answer a question starts no run, installs nothing, edits no configuration, publishes nothing and deletes nothing. Reading the repository and running `crust` commands that only read are allowed.
- Installation, a configuration edit, publication and deletion each need the developer's word for that action. A general request for help is not that word.
- This skill launches and observes pi-crust. It never plans, implements, tests or reviews in an Activity's place. When a run fails and the developer asks for the code to be fixed directly, explain this and offer the commands that steer or recover the run.
- Drafting and reviewing the request text is this skill's own work, done before the launch. It is not an Activity's work.
- Never edit, move or delete a run's recorded files.

## Interactive commands

`crust please`, `crust join` and a first `crust init` ask their questions in a terminal. When this host cannot give the developer that interaction, print the command and ask the developer to run it in their own terminal. Do not attempt to run it, and do not assume a shell escape, a terminal interface or a background process that the host may lack.

`crust init --yes` takes the defaults without asking. Use it only after explaining the defaults it takes and receiving the developer's authorization for them, never as a silent substitute for the interactive choice. [cookbooks/get-started.md](cookbooks/get-started.md) states those defaults.

## The command line is the authority

- Flags and syntax come from `crust help <command>`. Run it before composing a command whose flags have not been read in this session, and answer a question about flags from its output, not from memory and not from this skill.
- The Lifecycles, planners, Activities and terminal Activities a repository offers come from `crust list --json`, read each time they are needed. `crust list` is the form for a terminal. Refuse a response whose `schema_version` is not the supported discovery schema version. Names in this skill's examples are examples, and the catalogue decides what exists. Never offer a terminal Activity as something to run on its own.
- Effective settings, and the file each one comes from, are answered by `crust config`.
- Observe a run only through `crust` commands. Do not open, query or read the trace database, and do not build a path into the data directory.
- Every pi-crust operation is a `crust` command or an edit to the developer's own configuration files.

## Routing

Load a cookbook only when the request needs it, then follow it. Load none at startup. Before [cookbooks/launch.md](cookbooks/launch.md), load one of the two cookbooks that prepare the request text.

| The developer wants to                                                                                                                       | Load                                                                                                                         | Commands it covers                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Install `crust`, set pi-crust up in a repository, try it for the first time, or learn which commands exist                                   | [cookbooks/get-started.md](cookbooks/get-started.md)                                                                         | `crust --version`, `crust doctor`, `crust init`, `crust demo`, `crust help`, `crust default`                               |
| Know what can be run here, or pick the Lifecycle or the Activities for a piece of work                                                       | [cookbooks/choose-a-lifecycle.md](cookbooks/choose-a-lifecycle.md)                                                           | `crust list`, `crust list --json`, `crust triage`, `crust operator`, `crust please`                                        |
| Launch a request that was stated outright                                                                                                    | [cookbooks/prepare-the-request.md](cookbooks/prepare-the-request.md), then the launch cookbook                               | none of its own                                                                                                            |
| Launch, or file as an issue, what this session explored or decided                                                                           | [cookbooks/prepare-the-request-from-a-session.md](cookbooks/prepare-the-request-from-a-session.md), then the launch cookbook | none of its own                                                                                                            |
| Start a run of a Lifecycle by name, one Activity, an ordered chain of Activities or Activities at once, or check changed files without a run | [cookbooks/launch.md](cookbooks/launch.md)                                                                                   | `crust run`, `crust ship`, `crust gh-issue`, `crust ship-plan`, `crust ship-outcome`, `crust verify`                       |
| See how a run is going, what it did, what it cost or which runs exist                                                                        | [cookbooks/watch.md](cookbooks/watch.md)                                                                                     | `crust report`, `crust report-json`, `crust sessions`, `crust activity-runs`, `crust tail`, `crust procs`, `crust observe` |
| Unblock, redirect, question, revise, continue or end a run                                                                                   | [cookbooks/steer-or-recover.md](cookbooks/steer-or-recover.md)                                                               | `crust resume`, `crust message`, `crust ask`, `crust amend`, `crust join`                                                  |
| Change models, Activities, Lifecycles or repository tasks, or where run data lives                                                           | [cookbooks/configure.md](cookbooks/configure.md)                                                                             | `crust config`                                                                                                             |
| Refresh a repository's setup, or forget old runs                                                                                             | [cookbooks/housekeeping.md](cookbooks/housekeeping.md)                                                                       | `crust update`, `crust prune`                                                                                              |
