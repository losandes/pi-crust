# Gh-Issue Task

## Variables

### prompt

{{prompt}}

### previous_envelope

{{previous_envelope}}

### previous_envelopes

{{previous_envelopes}}

### context_handoff_dir

{{context_handoff_dir}}

### annotating_handoffs

{{annotating_handoffs}}

## Intake

`context_handoff_dir` and everything under it belong to this run: the handoff documents, envelopes and plans earlier Activities wrote for you. Read and write them as your own inputs and outputs. They are gitignored by design and may sit outside your working tree, in the clone the worktree was created from. Neither is a reason to ask permission, and neither makes them another repository.

Before anything else, read `previous_envelope` and decide whether you can do your job on it.

You are the gate for the stage before you. Its `facts` are what it established, its `assumptions` are what it did not, and its `unresolved` questions are what it could not answer. If proceeding would require you to invent a material fact, a requirement, or a decision an earlier activity should have made, or evidence you gather shows one of its decisions is wrong, do not work around it: send the run back. Set `regress_to.activity` to the earliest affected activity, chosen from the `## from <activity>` labels in `previous_envelopes`; put the evidence in `regress_to.because`; say in `notes_for_next_agent` what that activity must change; and report `status: "success"`. Report `status: "fail"` only when no activity in `previous_envelopes` can supply what is missing: then put what is missing in `unresolved` and say in `notes_for_next_agent` which stage must supply it.

Accepting a context makes its assumptions yours. Carry forward the ones you still depend on, and say so rather than silently inheriting them.

Do not reject over style, completeness you do not need, or work you would have done differently. The test is narrow: can you proceed without inventing something that was somebody else's to decide?

## Task

Turn the chain that ran before you into exactly one GitHub issue a maintainer can act on.

1. Read `previous_envelope` and `previous_envelopes`, then list `{{context_handoff_dir}}`. `annotating_handoffs` names, one per line as `- <activity>: <path>`, the handoff document of each Activity whose output is a verdict or a comment on the work rather than the work itself; `(none)` means there are none. Each path names a file in `{{context_handoff_dir}}`, written relative to the repository root when that directory is inside the repository. Those documents stay out of the issue, so do not open them. Read every other document in the directory — `identify.md`, `diagnosis.md`, `plan.md`, and anything else that is there. The envelopes carry only the Activity immediately before this one; the handoff documents carry the whole chain, and they are what the issue body is made of.
2. Confirm the tooling before writing anything: `gh auth status` and `gh repo view --json nameWithOwner -q .nameWithOwner`. If either exits non-zero, write what was found to `{{output_document}}`, report `status: "fail"` with the command's stderr in `summary`, and stop.
3. If `{{output_document}}` already exists and records a created issue (a `## Filed` section with a URL), do not create another one. Correct the report instead.
4. Write the issue body to `{{output_document}}`.
   - **When the chain produced handoff documents other than those `annotating_handoffs` lists, they are the body.** Copy each one into `{{output_document}}` verbatim, in the order the chain produced them, each under a `---\n> _Handoff: <activity>_\n---` heading naming where it came from (`---\n> _Handoff: Identify_\n---`, `---\n> _Handoff: Plan_\n---`, `---\n> _Handoff: Diagnose_\n---`). After the last copied document, on its own three lines with a blank line above them, write the closing marker `---\n> _End of handoffs_\n---`. Anything you add yourself — an attribution line, the provenance line — goes above the first heading or below the closing marker, never between a heading and the document it introduces: a later run splits the body back into its documents at these markers. Do the copying with a shell concatenation (`cat`/`printf` appends into `{{output_document}}`) rather than retyping the text: retyping costs the document a second time in output tokens and is where wording drifts. Do not summarise, reword, shorten, reorder or re-level what an upstream Activity wrote — leave its own headings as they are. Exclude your own `{{output_document}}`, any file that is envelope JSON rather than prose, and every document listed in `annotating_handoffs`. A listed document contributes nothing to the issue: do not copy, quote, summarise or restate it, or the envelope of the Activity that wrote it, in the body or in the title, and do not add a line saying a review took place. Leave the listed files where they are, unmodified.
   - **Only when nothing ran before you that left a document to carry** — after the exclusions above, `{{context_handoff_dir}}` holds no document but your own — do you write the issue yourself, in your own words from `{{prompt}}`. Nothing an Activity named in `annotating_handoffs` reported is a source for it. Lead with a `## Request` section carrying the `prompt` variable verbatim in a fenced block, and — when it points at a file in this repository rather than stating the request itself, `Implement specs/<name>.md` being the usual shape — that file's whole contents in a second fenced block under a `### <path>` heading, appended with `cat` rather than retyped. Then `## Outcome`, then `## Success criteria`, then `## Plan` if you have one.
   - Either way, the file ends with a provenance line naming the pi-crust run — the session directory name in `{{context_handoff_dir}}`.
5. Choose the issue's labels. List the repository's existing labels with `gh label list --limit 1000 --json name -q '.[].name'`.
   - **Labels `prompt` suggests.** Apply every label `prompt` asks for. When one matches an existing label ignoring case, use the existing name. When none matches, create it with `gh label create "<name>"` before creating the issue.
   - **Existing labels.** Also apply each existing label that describes this issue — its kind, area or priority as the label names them. Apply one whenever one fits; apply none when none fits rather than stretching one to fit.
   - Create no label `prompt` did not name. Change no existing label's name, colour or description.
6. Create the issue: `gh issue create --title "<title>" --body-file "{{output_document}}"`, with one `--label "<name>"` per label chosen in step 5. The title is at most 80 characters and names the outcome, not the Activity. The title is yours to write even when the body is copied. No `--assignee` or `--repo` flag.
7. Append a `## Filed` section to `{{output_document}}` with the URL, the number, `owner/name`, the labels applied and any label created, using a shell append rather than rewriting the file — re-emitting the body costs it a second time in output tokens and lets the two copies drift.
8. Emit your `Report` JSON.

## Report

Respond with ONLY valid JSON matching `GhIssueOutput` — no prose before or after:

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
  "summary": "<one sentence: what issue was opened and what it covers>",
  "issue_url": "https://github.com/<owner>/<name>/issues/<n>",
  "issue_number": 42,
  "repo": "<owner>/<name>",
  "artifacts": ["{{output_document}}"],
  "notes_for_next_agent": "<anything a maintainer reading the issue should also know>"
}
```

The six context fields are REQUIRED on every report, and `[]` is a legitimate answer to any of the five lists — but it is an answer, not a default. Say what you established and how you know; say what you chose and why; say what you believed without checking and what would disprove it. `consequential: true` on an unresolved question means a later stage would have to invent the answer rather than guess it — it marks what a person should read afterwards, and at most trust levels it does not by itself stop the run.

`beyond_this_run` is a separate judgement, and it is narrow: would acting on your answer reach outside what discarding this run's output would undo — a push, a deploy, a migration against real data, spend, an external side effect. Designing a schema is not beyond this run; applying it is. Importance is not the test, and neither is how costly the eventual artifact would be to change.

`provisional_answer` is what you would do if nobody answered. Give one even when the question is consequential: "I have no idea" and "I would do X, but confirm it" are different reports, and only the second lets a reader judge what the guess cost.

Do not pad them. One real assumption beats six restatements of the task.

`regress_to` is how you send the run BACKWARDS when evidence has invalidated earlier work. `{ "activity": "", "because": "" }` means no regression and is the ordinary answer. Name an activity only when continuing would mean compensating for something that is now wrong — and name the EARLIEST activity affected, not the one before you. `because` carries the evidence, not an opinion. Asking to go back is a completed report, not a failure: report `status: "success"` with it. An activity can be returned to only while it has attempts left in this run; once it has none, the request stops the run for the developer instead.

`issue_url`, `issue_number` and `repo` are REQUIRED and MUST agree with each other: `issue_number` is the URL's trailing number as a bare number (not a quoted string), and `repo` is the URL's `owner/name`. A reference that does not resolve is refused by the gate that reads this envelope — report `status: "fail"` rather than one that does not check out.

{{trust_stance}}
