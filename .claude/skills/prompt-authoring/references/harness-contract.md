# What a pi-crust prompt owes the harness

Everything here is observable in the runtime, with the file that settles it named. These are the parts of a prompt that an optimization pass must not change by accident; everything else in the file is prose, and prose is what the rewrite is for.

## Where prompts live and which copy runs

An Activity names one prompt directory containing `system.md` and `user.md`; [the configuration reference](../../../../packages/crust/docs/config.md#prompts) defines directory resolution and validation.

`revisePromptPath` in `packages/crust/src/domains/agents/src/data/prompt-files.ts` selects a regular sibling `revise.md`, falling back to `user.md`. A revise round (review findings present, gate violations absent) renders it in place of `user.md`. A first attempt or a gate-failure retry still renders `user.md`.

## Variable substitution is literal, and unknown names are silent

`render` in `packages/crust/src/domains/agents/src/data/prompt-files.ts` replaces `{{name}}` with a string for each key it is given, by `split`/`join`. It does no parsing, so:

- `{{ name }}` with spaces is not a key and is left in the text
- A name the harness does not supply is left in the text, and the agent reads the braces
- A variable a prompt never uses costs nothing

`packages/crust/src/domains/activities/src/use-cases/execute-agent.ts` builds the whole set:

| Variable               | Carries                                                                                                                                                                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prompt`               | The operator's request for this run                                                                                                                                               |
| `previous_envelope`    | The immediately preceding Activity's report as JSON, or `(none)`                                                                                                                  |
| `previous_envelopes`   | Every upstream envelope, each labelled with its Activity — identical to the above when there is one upstream                                                                      |
| `context_handoff_dir`  | The absolute handoff directory for this run                                                                                                                                       |
| `output_document`      | Where this Activity's own document goes, derived from its `writes`                                                                                                                |
| `annotating_handoffs`  | Each Activity whose succession resolves to `annotates`, as `- <activity>: <handoff document>`, or `(none)`                                                                        |
| `superseding_handoffs` | Each superseding Activity whose handoff document is in this run's handoff directory, attributed to the Activity that wrote it, as `- <activity>: <handoff document>`, or `(none)` |
| `changed_files`        | The paths the call is about, or `(none)`: for a judging Activity the run's change or the named scope, otherwise the working tree's changed and untracked paths                    |
| `change_base`          | Where that change is when it is not the uncommitted working tree: the named scope, or the commit the run started from with the command for reading it                             |
| `step_catalogue`       | The Activity registry, rendered — only the operator prompt uses it                                                                                                                |
| `trust_stance`         | The trust dial in words                                                                                                                                                           |

Three absences are deliberate and worth knowing before inventing a placeholder:

- **Steering has no variable.** It is appended to the rendered user prompt in `execute-agent.ts`, so no prompt can forget it. `{{steering}}` would render as text
- **Gate violations and review findings have no variable.** The engine appends them after steering: gate violations use `feedbackBlock`, review findings use `findingsBlock`. If both are present, gate violations take precedence and no findings block is appended
- **`previous_envelope` carries one stage only.** Anything a later Activity needs travels in the handoff document, which is why prompts name `{handoff}` paths explicitly

## The Report example is the envelope's interface

`execute-agent.ts` parses the agent's output with the Activity's zod schema from `packages/crust/src/lib/contracts/src/envelope.ts`. The ```json block under `## Report` is how the agent learns the field names, so the example and the schema are one contract in two files:

- A field removed from the example is a field the agent stops emitting, and a required one failing to parse fails the call
- A field removed from the schema must be removed from the example too, or the agent emits something nothing reads
- Field names, not just their presence: `regress_to`, `objective_met`, `notes_for_next_agent`, `artifacts`, `commit_message`, `status`, `summary`, and the five context lists are read by name

## Instructions nothing checks

No test asserts the wording of a prompt, and `check-prompt.sh` tracks only variables, Report fields, interface-shaped literals and sections. These instructions are depended on all the same, so a rewrite keeps what each one tells the agent:

- `gh-issue/user.md` and `gh-issue/system.md` — the superseding handoff variable, heading attribution, Activity label creation and deduplication, label read-back and reporting rules, and import treatment of file-name headings
- `identify/user.md`, `diagnose/user.md` and `triage-feedback/user.md` — the `## Carry the request forward` section, kept byte-identical in all three, and the equivalent instruction in `gh-issue/user.md`
- `gh-pull-request/system.md` and `gh-pull-request/user.md` — the prohibition on arguing the change should be merged, the statement that the harness owns the issue link and the `## Activities` and `## Checks` sections, and the no-attribution, no-envelope-JSON, no-git-or-`gh`, read-only instructions
- Every prompt that names `{{context_handoff_dir}}` — the paragraph opening `## Intake`, which authorizes reading and writing the run's handoff directory although it is gitignored and may sit outside the worktree. An agent whose own instructions forbid either stops and asks for permission without it
- `build/revise.md`, `test/revise.md` and `plan/revise.md` — the findings-only task, preservation and scope sentences, the tester-only restrictions and escalation sentences, the Report span copied from each Activity's `user.md`, and an Intake section holding only the handoff authorization paragraph that opens `user.md`'s Intake

## What the prompt tests cover

The suites in `packages/crust/src/prompts/` test what the harness does with the shipped prompts, not what the prompts say:

- `earlier-work.test.ts` — each earlier Activity's report reaches the composed instructions, with every variable rendered
- `revise-round.test.ts` — a revise round renders `revise.md` with the review findings and steering and without the original request, and a gate failure renders `user.md` with the gate feedback
- `report-examples.test.ts` — a Report example parses against the envelope schema its Activity's configuration names
- `handoff-dividers.test.ts` and `triage-feedback/prompt-content.test.ts` — a prompt names the literals the harness parses: the importer's handoff markers, and every disposition and remedy the triage schema accepts

Run `RUN_INTEGRATION_TESTS=false CLAUDECODE=1 bunx bunt packages/crust/src/prompts --parallel | bunx buntap --agent --no-color` after any edit.

## The house structure

Every shipped `system.md` carries `## Purpose`; all but one also carry `## Instructions`. Every shipped `user.md` carries `## Variables`, `## Intake`, `## Task` and `## Report`, in that order. `check-prompt.sh` enforces those sections, because a missing one is usually a rewrite that merged two sections and lost the boundary between what the agent is given and what it must return.

Every shipped `revise.md` carries the same four sections as `user.md` — `## Variables`, `## Intake`, `## Task` and `## Report`, in that order — and no `{{prompt}}` placeholder. Its task answers review findings rather than repeating the original request.
