---
Context: All apps
---

# Charge every execution to one attempt budget

## Status

accepted

## Decision

Going back is the run executing work again that it already executed in this run process. Every execution counts against the executing Activity instance's budget, whatever caused it. Execution N of a budget of N happens; execution N+1 does not. A revise run spends the writer's account, not an additional account under its own run name.

| Form                | Kind                       | What triggers it                                 | What executes again                                                            | What it spends                                                                     | What the run records                                                           | When no attempts are left                                                                                                                        |
| ------------------- | -------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gate retry          | Failed check               | An output gate fails                             | That Activity                                                                  | One attempt of that Activity                                                       | The earlier Activity run becomes `superseded`                                  | Mark the standing run `fail` and throw the refusal account                                                                                       |
| Task retry          | Failed check               | A `change` or `after` task fails                 | Each Activity whose changed paths the task selected                            | One attempt of each retried Activity                                               | As for a gate retry, beside the task's failed block                            | As for a gate retry                                                                                                                              |
| Task return         | Failed check               | A `before` or `deliver` task fails               | The last writer and everything after it                                        | One attempt of the destination, then one of each downstream Activity that executes | `regression` with `kind: failed-check` and `from: tasks:<moment>`              | Record `regression_exhausted`, cancel unreached work and block delivery with the account                                                         |
| Requested return    | Chosen                     | An Activity reports `regress_to`                 | The named earlier Activity and everything after it                             | One attempt of the destination, then one of each downstream Activity that executes | `regression` with `kind: chosen`; invalid requests record `regression_refused` | Record `regression_exhausted`, cancel unreached work and end not accepted; an asker reporting `fail` stays failed                                |
| Revise round        | Chosen                     | A review group does not approve                  | The preceding writer under the revise run name, then every review of the group | One attempt of the writer and one of each review                                   | Review reports, the revise Activity run and persisted dispute rounds           | Start no round, print each refusal account and settle `exhausted` with those accounts and the dispute report path                                |
| Downstream re-entry | Inherits the return's kind | The fold reaches work after a return destination | Every Activity of the Unit                                                     | One attempt of each executing Activity                                             | Activity run rows with the downstream return cause                             | Start nothing in the Unit, print each refusal account, cancel unreached work and append a not-accepted `attempts:<instance>` outcome per refusal |

Make the exhaustion decision in one place, before an autonomous re-execution starts. Report one account naming the instance, its budget, each spent attempt's cause in order, and what asked for another. Gate and task retries share their check and retry implementation. Requested and task-caused returns share their destination check and return implementation. The attempt is charged only by the step that actually executes; replay spends nothing.

Check an entire revise round's writer and reviews before starting it. A return checks only its destination, not later work: each downstream Unit is checked when reached. An Activity executing again after a return is charged with that cause, not as a first attempt. A review asked again is charged with the revise round that caused it.

A failed gate or repository task is shown as a failure; an Activity's request or a review that did not approve is shown as a choice. This is the developer's classification of 2026-12-01, not a distinction inferred from the event name.

These standing rules remain in force:

- A person's steer, replay or resume is not an attempt. Replay executes nothing, and a resumed run counts from zero.
- A run joined to an existing session without resuming starts each Activity at what the session already recorded. Its first execution of an Activity in the new process is not refused; later autonomous re-executions are checked.
- A Lifecycle naming an Activity in two places gives each place its own budget, shared by that place's executions and revise rounds.
- Neither agent settles its own disagreement. The harness applies the dispute evidence and repeat rules.
- Trace changes are additive: `regression`, `regression_exhausted` and `regression_refused` keep their names and existing fields. A `kind` field distinguishes `chosen` from `failed-check`. No recorded row is rewritten.
- In a concurrent Stage only the first-declared Activity's `regress_to` is read.

A review needs at least as many attempts as the Activity whose work it reviews. Set that in configuration, not as an exception to the attempt rule. A review's own failed checks also spend its attempts.

| Rejected alternative                                | Reason                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| A separate account for revise rounds                | Permits more executions than the writer's declared budget                            |
| Exempt downstream executions after a return         | Makes the same budget mean different execution counts by cause                       |
| Derive review budgets from their writer             | Adds an exception inside the rule instead of an explicit configuration value         |
| New event names for chosen and failed-check returns | Existing recorded runs would not carry them; an additive field preserves readers     |
| One extra event per execution                       | Duplicates the Activity run row                                                      |
| Merge the revise loop into the fold                 | Shared charging, refusal and return recording do not require replacing either driver |

## Context

[Issue 251](https://github.com/losandes/pi-crust/issues/251) records the investigation at `06cdc66`. F1 traces the original shared ceiling to `40f563b`. F2 identifies the later duplication in `dc8b970`: task retries copied gate retries, while task returns and requested returns recorded the same transition independently. F3 found no record defining going back. [Run repository tasks at moments](../deterministic-verification/run-repository-tasks-at-moments.md) defined task routing, and [Envelope succession](../activity-handoff/envelope-succession.md) left the revise loop's choice of writer standing, but neither defined the whole attempt rule.

F6 found that return events mixed chosen and task-caused returns, distinguished only by the `from` prefix. F7 found different exhaustion messages and endings. F8 found revisions charged separately from their writer even though the handoff reference said they shared a budget. F9 found downstream executions after returns unchecked and labelled first attempts. The issue reports run `45c21bdd` with five build executions before a revise round and six executions of each review in one process; these are the investigation's recorded observations, not a new query made for this change.

The developer's answer to Q3 on 2026-12-01 fixes the classification:

```text
Q3 - P1, P2, P3- gate / change / after / before / deliver failures should show the failed symbol as they do today - while they result in a revert to, they represent scripts exiting non-zero, so a failed symbol is an accurate representtation. Where as a reviewer asking for a revision round, or an activity asking a question of a previous activity are the things I want to observe as _choosing to revert_.
```

The answers to Q6 and Q7 reject separate budgets and unchecked downstream executions:

```text
Q6 - My god. What don't you understand about KISS!? 3 attempts is 3 attempts!? Why would 3 attempts be 3 attempts accept under certain circumatances?
```

```text
Q7 - My god - attempts = 3 means attempts = 3. This is simple math.
```

Implementation inspection at `275f0ce` corrects F11 of the issue: re-asked reviews already ran under their chain instance name. The discarded instance option had no effect because the resolver renumbered its singleton input. They needed a refusal check and the real cause, not new run names.

## Consequences

A machine or repository layer raising a writer's budget must also raise its reviews' budgets, or the run stops when a review runs out. Shipped configuration and each shipped Activity example are tested for this relationship. This does not reserve extra headroom for a review's own failed gates.

A known gap is deferred: a review named in two review groups still has both groups' re-asks run and charged under its first place. The budget-per-place rule is not yet implemented for that re-ask case. Correcting it would change recorded review run names, outside this change's scope.

From this change on, a Lifecycle naming an Activity twice records each place under its own instance name. Older runs recorded both places under the last instance. Resuming such an older run may therefore execute the first place again under its corrected name. No shipped Lifecycle repeats an Activity name.

Each form retains its ending listed in the table. In particular, retries throw, task returns block delivery, and requested returns and revise exhaustion end not accepted, preserving the terminal Activity's acceptance decision. A failed delivery task after a person accepted the run is recorded as `regression_exhausted` with `kind: failed-check`, without inventing an attempt refusal.

Joined sessions retain their existing seed. Earlier revise rows in a joined session were recorded under revise run names and are not retroactively reassigned to writer accounts. No migration or history rewrite accompanies this decision.
