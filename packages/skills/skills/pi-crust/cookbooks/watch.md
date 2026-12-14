# Watch a run

Load this cookbook when the developer asks how a run is going, where it stopped, what it cost, or which runs exist. Read `crust help <command>` for syntax.

## Read the report

Runs here — read the run state as JSON:

```sh
crust report-json <run-id>
```

In your terminal — display the report for a person:

```sh
crust report <run-id>
```

For a run with work left, also execute the human-readable `crust report <run-id>` form above. Obtain the continuation or decision command from that output and show it verbatim; `report-json` carries no continuation command.

Read the responses rather than assuming their fields. The report answers which Activity runs occurred and their statuses, which check failed and its violations, the cost, the first Activity not yet successful, and how to continue the run.

Exit `0` means the run succeeded with nothing left to resume, including a run explicitly ended as successful. Exit `1` means failed or incomplete. Exit `2` means no such session or a usage or reporting error. Exit `3` means waiting for a person, `4` means still running, and `5` means stopped. Read a nonzero report as run information rather than automatically retrying the command.

## Find or follow a run

To find a run identifier, `crust sessions` lists recent runs. To see Activity run status in sequence, use `crust activity-runs <run-id>`. For live events, use `crust tail <run-id>`. To see what a run has alive, use `crust procs <run-id>`.

For a visual trace, `crust observe` starts the UI and keeps running. If the host can keep a command running while the session continues, use that capability and show the actual and terminal forms as required. Otherwise print the command and ask the developer to run it in their own terminal. Apply the same fallback to a live tail that must stay open.

When watching is requested, repeat the report at intervals. Never volunteer a status report nobody asked for.

## Explain what happened

Tell the developer, in this order:

1. The Lifecycle and the configuration file when it was not the default.
2. The Activity that is running or failed.
3. The Activity run statuses in sequence.
4. The check violations or error verbatim when there is a failure.

A partial run is not a success. A failed Activity run may have never completed; a queued one never started.

If a run goes quiet, read `crust activity-runs <run-id>` first, then `crust procs <run-id>`, then load [steer-or-recover.md](steer-or-recover.md). Silence alone does not establish success or a cause.
