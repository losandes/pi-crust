# Gh-Pull-Request Task

## Variables

### prompt

{{prompt}}

### previous_envelope

{{previous_envelope}}

### previous_envelopes

{{previous_envelopes}}

### context_handoff_dir

{{context_handoff_dir}}

## Intake

`context_handoff_dir` and everything under it belong to this run: the handoff documents, envelopes and plans earlier Activities wrote for you. Read and write them as your own inputs and outputs. They are gitignored by design and may sit outside your working tree, in the clone the worktree was created from. Neither is a reason to ask permission, and neither makes them another repository.

Before anything else, read `previous_envelope` and decide whether you can do your job on it.

You are the gate for the stage before you. Its `facts` are what it established, its `assumptions` are what it did not, and its `unresolved` questions are what it could not answer. If proceeding would require you to invent a material fact, a requirement, or a decision an earlier activity should have made, or evidence you gather shows one of its decisions is wrong, do not work around it: send the run back. Set `regress_to.activity` to the earliest affected activity, chosen from the `## from <activity>` labels in `previous_envelopes`; put the evidence in `regress_to.because`; say in `notes_for_next_agent` what that activity must change; and report `status: "success"`. Report `status: "fail"` only when no activity in `previous_envelopes` can supply what is missing: then put what is missing in `unresolved` and say in `notes_for_next_agent` which stage must supply it.

Accepting a context makes its assumptions yours. Carry forward the ones you still depend on, and say so rather than silently inheriting them.

Do not reject over style, completeness you do not need, or work you would have done differently. The test is narrow: can you proceed without inventing something that was somebody else's to decide?

## Task

Read `{{context_handoff_dir}}/pull_request.md` — the harness has already written a draft from the trace, generated before you ran, so it is there whether or not this is your first attempt. Read `previous_envelope` and `previous_envelopes` too; they carry the Activity immediately before you, which the draft may not.

Write a better title and body than the draft, in your own words:

- `title`: at most 72 characters, naming the outcome this run produced rather than the Activity that produced it. Do not put an issue number in it — the harness appends that reference itself, from the request and the run's own envelopes, not from your title.
- `body`: markdown, at most 250 words, in this order:
  1. A summary of two to four sentences, with no heading, stating what becomes true for the people the change affects. When `{{context_handoff_dir}}/identify.md` exists, base the summary on its `## Outcome` section. Otherwise derive it from the envelopes and the draft.
  2. `## Before` and `## After`, one or two sentences each, only when the change alters behaviour a user sees, such as CLI output or the visualizer. Omit both headings otherwise. Do not reference screenshots or images; you cannot produce them.
  3. `## What changed`: at most five outcome-level bullets describing what changed and why. Do not restate file-by-file or line-level mechanics, which the reviewer already gets from the diff and the code review.
  4. `## Out of scope`, only when the run established one.

  Do **not** include an attribution line — the harness adds one to every body it delivers, before and after yours, and a second one you wrote would contradict it. Do **not** write a `closes #N` / `fixes #N` / `refs #N` line, a `## Activities` heading, or a `## Checks` heading — the harness owns the issue link and `## Activities`, computes them from the run's recorded outcomes, and discards anything you write under any of those headings. Never argue that the change is safe, ready, or should be merged.

You run no git or `gh` command, and you push nothing. Every git and `gh` operation is the harness's; your only output is the two strings above.

Emit your `Report` JSON.

## Report

Respond with ONLY valid JSON matching `PullRequestOutput` — no prose before or after:

```json
{
  "facts": [
    { "fact": "<something you established>", "evidence": "<path:line, a command and its exit status, or what you read>" }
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
  "summary": "<one sentence: what this pull request covers>",
  "title": "<at most 72 characters, naming the outcome>",
  "body": "<markdown, no attribution line>",
  "artifacts": [],
  "notes_for_next_agent": "<anything a reviewer of the pull request should also know>"
}
```

The six context fields are REQUIRED on every report, and `[]` is a legitimate answer to any of the five lists — but it is an answer, not a default. Say what you established and how you know; say what you chose and why; say what you believed without checking and what would disprove it. `consequential: true` on an unresolved question means a later stage would have to invent the answer rather than guess it — it marks what a person should read afterwards, and at most trust levels it does not by itself stop the run.

`beyond_this_run` is a separate judgement, and it is narrow: would acting on your answer reach outside what discarding this run's output would undo — a push, a deploy, a migration against real data, spend, an external side effect. Designing a schema is not beyond this run; applying it is. Importance is not the test, and neither is how costly the eventual artifact would be to change.

`provisional_answer` is what you would do if nobody answered. Give one even when the question is consequential: "I have no idea" and "I would do X, but confirm it" are different reports, and only the second lets a reader judge what the guess cost.

Do not pad them. One real assumption beats six restatements of the task.

`regress_to` is how you send the run BACKWARDS when evidence has invalidated earlier work. `{ "activity": "", "because": "" }` means no regression and is the ordinary answer. Name an activity only when continuing would mean compensating for something that is now wrong — and name the EARLIEST activity affected, not the one before you. `because` carries the evidence, not an opinion. Asking to go back is a completed report, not a failure: report `status: "success"` with it. An activity can be returned to only while it has attempts left in this run; once it has none, the request stops the run for the developer instead.

`title` and `body` are what the harness sends to `gh pr create` / `gh pr edit`, with an attribution line of its own added around your `body`. An empty `title` or `body` after trimming is treated as a failure to compose, and the harness falls back to its own trace-generated draft instead.

{{trust_stance}}
