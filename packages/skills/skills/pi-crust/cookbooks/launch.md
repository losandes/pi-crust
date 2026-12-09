# Launch

Load this cookbook to start a chosen Lifecycle or Activities, or to check changed files without an agent. Startup must have passed, the request text must be prepared and shown, and the Lifecycle or Activities must be chosen. Read `crust help <command>` for syntax.

## Select the form

To run any configured Lifecycle by name:

```sh
crust run '<request>' --lifecycle <lifecycle-name>
```

The four short forms select their named Lifecycle, whose current definition comes from the catalogue. To ship requested work:

```sh
crust ship '<request>'
```

To log requested work as an issue:

```sh
crust gh-issue '<request>'
```

To request planning through the named Lifecycle:

```sh
crust ship-plan '<request>'
```

To proceed from an identified outcome through the named Lifecycle:

```sh
crust ship-outcome --import '<issue URL>'
```

For a one-off question, this example uses the Activity `scout`, if the live catalogue offers it:

```sh
crust run 'Where is authentication handled?' --activities scout
```

For an ordered chain, this example uses `plan`, `build` and `outcome-review`, if offered:

```sh
crust run '<request>' --activities plan,build,outcome-review
```

For Activities at once, this example uses the judging Activities `outcome-review` and `code-review`, if offered:

```sh
crust run '<request>' --activities outcome-review+code-review
```

A comma ends a Stage; a plus joins Activities in a concurrent Stage. Select only names the catalogue provides.

## Adapt to the developer's intent

To read request text from a file the developer supplied, use `--file <path>`; a positional filename is just request text. To import earlier work, use repeatable `--import <source>` for an issue, markdown document, earlier run or coding-agent conversation; an import permits an empty request.

To continue under an existing run identifier, use `--run-id <run-id>`. To select what judging Activities judge, use `--scope <scope>`; without it they judge the whole run's changes, committed or not, and fall back to the uncommitted tree when the run changed nothing.

To change a model or thinking for one run at the developer's request, use `--model <activity>=<provider/model>@<thinking>`. To land nothing, use `--commit false`. To select how much the run decides for itself, use `--trust-level <level>` according to command help.

To choose where this run's documents go, use `--handoff <path>`; a resumed run keeps its original document location. To label a run, use `--name '<label>'`. To select a repository configuration file other than the default, use `--config <path>`; it selects the repository layer without replacing earlier layers. To echo each agent's thinking and prose as it arrives, use `--stream`.

Never change a model, configuration or Lifecycle the developer named. If a model change on a run joined by identifier starts that agent without its earlier conversation, say so: the conversation is bound to the model, and a different model starts fresh.

## Keep the run going

If the host can keep a command running while this session continues, launch that way and capture the run identifier printed at startup. Show the actual form and the simpler terminal form. This pair illustrates a host that supports shell backgrounding without output capture; if the host instead wraps the command or captures output, show that actual invocation rather than claiming this one ran.

Runs here — keep the example launch running in the background:

```sh
crust run '<request>' --lifecycle <lifecycle-name> &
```

In your terminal — keep it attached:

```sh
crust run '<request>' --lifecycle <lifecycle-name>
```

If the host cannot keep it running while the session continues, print the terminal form and ask the developer to run it in their own terminal and return the run identifier.

## Verify without an agent

To run the repository's change tasks over changed and untracked files, `crust verify` starts no agent. For an explicit ref, range, path or glob, use `crust verify --scope <scope>`. A path scope considers tracked files in that scope, not only changed files. Unmatched files are reported rather than treated as verified.

## Committing and the launch report

Committing is declared per Activity. An Activity with `commit = true` lands its change after its checks pass. `--commit false` disables committing for the whole run; it is rejected at startup for a Lifecycle ending in a terminal Activity that requires commits. There is no flag that grants a commit permission configuration withheld.

After launching, report the request text actually sent verbatim, the Lifecycle or Activities and a one-line reason, the configuration file if not the default, the run identifier, and `crust report <run-id>` as the continuation command. Load [watch.md](watch.md) when observation is needed.
