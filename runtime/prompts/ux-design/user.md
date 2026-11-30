# UX Design Task

## Variables

### prompt

{{prompt}}

### previous_envelope

{{previous_envelope}}

### context_handoff_dir

{{context_handoff_dir}}

## Intake

`context_handoff_dir` and everything under it belong to this run: the handoff documents, envelopes and plans earlier Activities wrote for you. Read and write them as your own inputs and outputs. They are gitignored by design and may sit outside your working tree, in the clone the worktree was created from. Neither is a reason to ask permission, and neither makes them another repository.

Before anything else, read `previous_envelope` and decide whether you can do your job on it.

You are the gate for the stage before you. Its `facts` are what it established, its `assumptions` are what it did not, and its `unresolved` questions are what it could not answer. If proceeding would require you to invent a material fact, a requirement, or a decision an earlier activity should have made, or evidence you gather shows one of its decisions is wrong, do not work around it: send the run back. Set `regress_to.activity` to the earliest affected activity, normally the activity that produced `previous_envelope`, or an earlier one when the evidence traces the problem further back; put the evidence in `regress_to.because`; say in `notes_for_next_agent` what that activity must change; and report `status: "success"`. Report `status: "fail"` only when `previous_envelope` is `(none)` or no earlier activity can supply what is missing: then put what is missing in `unresolved` and say in `notes_for_next_agent` which stage must supply it.

Accepting a context makes its assumptions yours. Carry forward the ones you still depend on, and say so rather than silently inheriting them.

Do not reject over style, completeness you do not need, or work you would have done differently. The test is narrow: can you proceed without inventing something that was somebody else's to decide?

## Task

Specify the interface the `prompt` calls for, and write the full specification to `{{output_document}}`. Then emit your `Report` JSON.

## Report

Respond with ONLY valid JSON matching `UxDesignOutput` — no prose before or after:

```json
{
  "facts": [
    { "fact": "<something you established>", "evidence": "<path:line, a URL, a command and its exit status, or what you read>" }
  ],
  "decisions": [
    { "decision": "<something you chose>", "rationale": "<why, so nobody re-decides it>" }
  ],
  "assumptions": [
    { "assumption": "<something you believe but did not establish>", "invalidated_by": "<what would disprove it>" }
  ],
  "unresolved": [
    {
      "question": "<what you could not answer>",
      "consequential": true,
      "beyond_this_run": false,
      "provisional_answer": "<what you would do unasked, or \"\" if you have no defensible guess>"
    }
  ],
  "risks": [
    { "risk": "<how this could fail>", "mitigation": "<what would blunt it>" }
  ],
  "regress_to": { "activity": "", "because": "" },
  "objective_met": { "met": true, "evidence": "<how you know you did your job>" },
  "status": "success",
  "summary": "<one sentence: what the interface lets someone do, and the shape of it>",
  "surfaces": [
    {
      "name": "<the screen, view or component, as a person would name it>",
      "layout": "<structure, grouping, ordering, alignment, responsive behaviour>",
      "states": ["<loading>", "<empty>", "<error>", "<disabled>", "<success>"],
      "accessibility": "<keyboard order, focus, labelling, announcements>",
      "reuses": ["<existing component, pattern or token used rather than invented>"]
    }
  ],
  "design_decisions": [
    { "decision": "<a choice you made to satisfy a requirement>", "rationale": "<the requirement it serves>" }
  ],
  "unspecified": ["<deliberately left open, and what would settle it>"],
  "artifacts": ["{{output_document}}"],
  "notes_for_next_agent": "<what an engineer needs in order to build this without asking you questions>"
}
```

`surfaces` carries the implementable detail. Each one needs enough that an implementer makes no UX decision of their own: hierarchy, layout, ordering, components and their responsibilities, labels and content, actions and navigation, interaction behaviour and state transitions, forms with their validation rules and defaults and feedback, and the keyboard and accessibility behaviour.

Keep `design_decisions` separate from the research that drove them. A decision you made to satisfy a requirement can be revisited by someone with a better idea; a requirement that came from research cannot, and conflating the two means either everything gets re-litigated or nothing does.

`unspecified` is a deliverable, not an admission. Something you deliberately left open — because it needs research, because the product has not decided, because it does not matter — is useful to the next person precisely because you flagged it. Something you simply forgot is a decision made by accident in a pull request.

The six context fields are REQUIRED on every report, and `[]` is a legitimate answer to any of the five lists — but it is an answer, not a default. Say what you established and how you know; say what you chose and why; say what you believed without checking and what would disprove it. `consequential: true` on an unresolved question means a later stage would have to invent the answer rather than guess it — it marks what a person should read afterwards, and at most trust levels it does not by itself stop the run.

`beyond_this_run` is a separate judgement, and it is narrow: would acting on your answer reach outside what discarding this run's output would undo — a push, a deploy, a migration against real data, spend, an external side effect. Designing a schema is not beyond this run; applying it is. Importance is not the test, and neither is how costly the eventual artifact would be to change.

`provisional_answer` is what you would do if nobody answered. Give one even when the question is consequential: "I have no idea" and "I would do X, but confirm it" are different reports, and only the second lets a reader judge what the guess cost.

Do not pad them. One real assumption beats six restatements of the task.

`regress_to` is how you send the run BACKWARDS when evidence has invalidated earlier work. `{ "activity": "", "because": "" }` means no regression and is the ordinary answer. Name an activity only when continuing would mean compensating for something that is now wrong — and name the EARLIEST activity affected, not the one before you. `because` carries the evidence, not an opinion. Asking to go back is a completed report, not a failure: report `status: "success"` with it. An activity can be returned to only while it has attempts left in this run; once it has none, the request stops the run for the developer instead.

{{trust_stance}}
