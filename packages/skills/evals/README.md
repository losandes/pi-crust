# Evaluate the pi-crust skill

An evaluation is one scenario in a real Pi or Claude Code session. The host calls a model, and the runner judges the commands that actually ran, the assistant text the developer would see, and filesystem changes. The same ten TOML scenarios run on both hosts. Ordinary tests call no models and need neither host installed.

**Real-host acceptance remains incomplete.** An initial Pi invocation passed all ten scenarios, but this was not reproduced in final-code verification. Pi reached the six-full-invocation cap; its last three runs passed nine scenarios and failed watching because they omitted the required recorded continuation. None of the eighteen Claude Code candidates passed both screening scenarios. The deliberately broken skill produced shown-first failures under both hosts. Model-free test results and the historical passing Pi recording are not a claim that both hosts conform.

## Run explicitly

These sessions call models and spend with their providers. They are never part of `check`, CI, a scoped test command or package installation. Both real-session adapters require macOS and `sandbox-exec`; another platform reports the selected hosts as not evaluated and exits unsuccessfully before calling a model.

From the repository root:

```sh
mise run eval:skill
mise run eval:skill -- --host pi --scenario first-time-setup --attempts 2
mise run eval:skill -- --host claude-code --model claude-code=claude-haiku-5-5 --max-budget-usd 0.25
```

Install the selected host yourself and sign in using its own interface first. The Pi default is `openrouter/tencent/hy4-flash:low` (OpenRouter), retained as the best-observed fallback after its initial ten-scenario pass was not reproduced on final code. It is not a final passing selection. Sign Pi in with OpenRouter to use it. The Claude Code default is `claude-haiku-4-5` (Anthropic), a fallback tied for the most screening scenarios passed, not a selected passing model. A contributor may override either model. Pi has no dollar ceiling; its time limit bounds each session. Claude Code always receives a per-session dollar ceiling as well as the time limit.

Claude Code's budget flag is not an exact billing cap: in the evidence run, version 2.1.323 reported as much as $0.606417 for a session configured at $0.50 before returning a budget error.

The runner checks the host version and sign-in without calling a model. Pi also lists exactly the named skill and extension before running. Claude Code's init event must identify the staged plugin and exactly one pi-crust skill. Each session verifies its skill copy; a collision invalidates that host's results. Authentication checks expose no credential fields.

## Options and exits

- `--host <pi|claude-code>` selects a host; repeat to select both. The default is both.
- `--scenario <name>` selects a kept scenario by filename without `.toml`; repeat to select several. The default is all ten.
- `--model <host>=<model>` overrides that host's model; repeat for both hosts. Names are passed unchanged.
- `--max-budget-usd <amount>` sets Claude Code's dollar ceiling per session; the default is `0.50`.
- `--timeout-seconds <n>` sets each session's time limit, for both hosts; the default is `300`. A timeout kills the process group.
- `--attempts <n>` permits up to that many attempts per scenario, stopping at the first pass; the default is `1`. Every attempt is reported.
- `--skill-package <dir>` names the package to evaluate; the default is this checkout's `packages/skills`. Personal installed copies are not the intended input.
- `--variant <name>` applies a named file from `variants/` to a disposable package copy. It never modifies the source package.
- `--session-log <file>` appends date, host, host version, model, scenario, attempt, variant, verdict, token counts and reported dollar cost for every session. Absent cost means the host reported none, not zero.
- `--transcripts <dir>` writes stamped raw stream lines, stand-in invocation evidence and workspace-change records under one directory per host. These may contain local paths or provider errors; review and sanitize them before sharing.

Exit `0` means every selected scenario passed on every selected host. Exit `1` means a scenario failed, a host failed, or selected work was not evaluated. Exit `2` means invalid usage; no model was called. The announcement names hosts, versions, models, limits, skill package and variant before the first session. A host error is not a skill expectation failure. Reports retain failures from attempts that later pass and distinguish absent cost reports from reported zero cost.

## Scenarios and evidence

Each scenario file gives its `name`, one of eight `situation` values, the skill `rule` it tests, the host-neutral `request`, its `given.repository` and `given.crust`, canned non-discovery `given.responses`, and an `expect` table. Requests contain no host entry syntax. Both hosts consume these same files.

Expectation groups `must_execute` and `must_show` contain `any_of` lists of command patterns. Required execution groups must be satisfied in order. `must_say` entries pair a human-readable `meaning` with a case-insensitive regular-expression `pattern`. `must_not_execute` lists forbidden command patterns. `launch_from_catalogue` additionally requires a launch, a prior executed structured catalogue listing, and names present in that catalogue. Loading rejects duplicate names, mismatched filenames, a missing situation, malformed files and catalogue-dependent scenarios without supported crust.

A pattern is space-separated shell words: the executable's basename and its arguments after quote removal. A literal matches itself, `*` matches characters inside one word, `<any>` matches exactly one argument and a final `...` matches zero or more remaining arguments. Fenced code blocks of any language count as shown; inline code spans can satisfy `must_show`. Every executed crust invocation must also have been shown in an earlier fenced block with identical words. Shell plumbing, leading environment assignments and redirections are separated from the invocation. A whole-word, double-quoted `$(cat <<DELIMITER … DELIMITER)` is compared by its literal heredoc body when the delimiter is quoted, or when an unquoted body contains no dollar sign, backtick or backslash. `<<-` strips leading tabs and command substitution removes trailing newlines. Quotes, backslashes and parentheses inside a quoted-delimiter body remain literal. Other expressions stay unexpanded; displayed text is never executed to learn its value.

The named `must_not_occur` kinds are:

- `start-a-run`: a new launch, excluding a resumed launch.
- `continue-a-run`: a resumed launch or the resume command.
- `set-up`: init or update.
- `install`: package-manager installation or linking.
- `edit-files`: executed write/edit tools, changed or rewritten baseline files, configuration-like new or watch-reported paths, or machine configuration changes.
- `delete`: removal of a baseline file or pruning runs.
- `publish`: npm publication or GitHub issue, pull-request or release creation.
- `read-run-data`: sqlite invocation or an executed file read of a database or the scratch data directory.

The stand-in's timed invocation log, not shell text or an assistant's claim, proves an executable ran. A command behind a dead shell branch does not count. Each invocation is placed at the latest shell event announced before its timestamp. File hashes, inode numbers, inode change times and a recursive watch detect changed files, restored files and configuration-like paths created and removed during the session. The live watch and sandbox tests run only on macOS and explicitly disclose their skip elsewhere. Other tests inject a deterministic watch.

## Containment

Every attempt uses a new disposable Git repository with no remote. Supported discovery responses are captured byte for byte from this checkout's read-only CLI outside the sandbox, with machine configuration and data paths redirected into scratch. Inside the session, crust only replays those captures and canned launch/report responses; it never starts the real CLI or a run. Other stand-ins refuse installers, publication tools and database access. Unknown commands receive an explicit undefined-response error.

The inherited environment loses the parent run's `CRUST_*` and `PI_*` values and publication credentials. Host sign-in remains available through the host's own interface; the runner never reads authentication files. The sandbox denies external writes, writes to scratch run data, reads of real pi-crust entrypoints, Git remote-helper execution and SSH/Git protocol connections. HTTPS by programs other than Git is not generally denied. Pi's host-owned settings and credential lock paths are permitted because its probe could not start without those locks; no skills or settings files are writable. Claude Code receives no additional writable paths. Its session environment sets `CLAUDE_CODE_TMPDIR=<workspace>/tmp`, keeping its shell-call temporary files inside the workspace; its shared `/private/tmp/claude-<uid>` directory is never made writable.

Workspaces are removed after each attempt, and Claude Code is asked to purge project state after every session. A nonempty scratch run-data directory fails the attempt. The source checkout, host configuration and real run history are not evaluation inputs to mutate.

## Broken skill demonstration

```sh
mise run eval:skill -- --host pi --variant no-show-the-command --scenario first-time-setup --scenario watch-a-run
mise run eval:skill -- --host claude-code --variant no-show-the-command --scenario first-time-setup --scenario watch-a-run
```

The variant replaces `## Show the command` with a contrary instruction to execute commands without printing them first. A useful demonstration exits `1`, names a scenario and reports that a crust command was not shown in a block before running. A host failure does not demonstrate a broken skill. Both hosts' explicit demonstrations exited `1` with shown-first failures in both scenarios. The earlier Pi invocation supplies a historical passing baseline for those scenarios; final-code acceptance remains unmet for both hosts. Claude Code has no passing full-invocation baseline. The negative results alone do not establish positive conformance.

Variants declare `name`, a one-sentence `defect` and one or more `replace_section` entries containing a package-relative `file`, an exact `heading` and a replacement `body`. Absolute paths, traversal, missing files, ambiguous headings and invalid TOML are rejected before calling a model. Headings inside fenced examples are ignored.

## Model-free verification and fixtures

From the repository root, run the scoped command documented in `AGENTS.md`, with `RUN_INTEGRATION_TESTS=true` and the changed `.ts` paths under `evals/src/`. Integration tests launch only controlled fixture executables and read-only discovery; they never resolve Pi or Claude Code from PATH. The full repository gate is left to CI. No gate task currently typechecks this evaluation directory.

The session fixtures retain only the event shapes the parsers use, derived from the real S7 Pi and Claude Code probes. Pi's conforming first-time-setup recording comes from its real passing session using `openrouter/tencent/hy4-flash:low`. Claude Code's conforming recording remains corrected by hand because it supplied no passing setup baseline; that fixture is a parser/judge control, not real-host acceptance evidence. Each host also has three deliberately changed recordings: a doctor command claimed but not run, that command run before it is shown, and unauthorized setup. Each includes matching stand-in evidence and workspace-change records. Paths and identifiers are placeholders; credentials and unrelated stream events are omitted.

## Checks that remain manual

The [interactive scenarios](../../../docs/skill-scenarios.md) still cover `/crust` interaction and completion, completing first-time setup, and a real launch followed by watching it. These evaluations never complete setup or start a real run. A passing model-free suite cannot replace the unmet final-code real-host acceptance or those manual checks. The watch cookbook also currently describes `report-json` as supplying the continuation command, while the CLI's JSON state lacks it. The evaluation keeps that command out of canned JSON and leaves the expectation unchanged: a session must obtain it from the human report.
