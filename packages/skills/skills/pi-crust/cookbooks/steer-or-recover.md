# Steer or recover a run

Load this cookbook to unblock, redirect, question, revise, continue or end a run. Read `crust help <command>` for the selected operation's syntax.

## Resume recorded work

Do not start a stopped run again from the top. Read `crust report <run-id>`, show the continuation command it prints and run exactly that command when authorized. A resume needs the run identifier; a run that finished successfully has nothing to resume. Earlier successful Activity results are replayed rather than paid for again.

If the report names a decision document, read it at the path the command printed to understand what the run needs.

## Choose who should receive the text

For a standing note that Activities still to run should read, or a decision on a waiting run, use `crust resume <run-id> '<text>'`. Its decision choices include approving, answering and rejecting; rejection sends the Activity the run stopped at back to revise. Select the form from the report and current help, not a guessed new launch.

For something the agent working now should hear, use `crust message <run-id> '<text>'`; it is for that agent, not a standing note to later Activities. Stopping that working agent uses the abort kind, for example:

```sh
crust message <run-id> 'Stop the current work.' --kind abort
```

To ask a finished Activity a question in its remembered conversation, use `crust ask <run-id> <activity> '<question>'`. To have a finished Activity revise its own work, use `crust amend <run-id> <activity> '<revision>'`; later Activities are not rerun, so do not present the revision as newly reviewed by them.

To step into a stopped run's conversation, use `crust join <run-id> <activity>`. This is interactive: when the host cannot provide the interaction, print the command and ask the developer to run it in their own terminal as [SKILL.md](../SKILL.md) requires.

## End rather than continue

Only on the developer's word, end the run:

```sh
crust resume <run-id> --decision end
```

This records it as stopped by default; use command help if the developer explicitly requests another final status.

If an Activity failed and the developer asks for its code to be fixed directly, decline to implement in that Activity's place as [SKILL.md](../SKILL.md) requires. Offer a standing note or decision with `crust resume`, a message to the working agent with `crust message`, a question with `crust ask`, revision with `crust amend`, or interactive continuation with `crust join`, according to who should do the work.
