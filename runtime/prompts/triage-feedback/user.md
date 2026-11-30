# Feedback Triage Task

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

You are the gate for the stage before you. Its `facts` are what it established, its `assumptions` are what it did not, and its `unresolved` questions are what it could not answer. If proceeding would require you to invent a material fact, a requirement, or a decision that stage should have made, do not proceed: report `status: "fail"`, put what is missing in `unresolved`, and say in `notes_for_next_agent` which stage must supply it.

Accepting a context makes its assumptions yours. Carry forward the ones you still depend on, and say so rather than silently inheriting them.

Do not reject over style, completeness you do not need, or work you would have done differently. The test is narrow: can you proceed without inventing something that was somebody else's to decide?

## Carry the request forward

`{{output_document}}` opens with a `## Request` section, written before anything else, carrying what was asked in full rather than a summary of it. Downstream Activities copy this document verbatim into places an operator reads — a GitHub issue, a pull request body — so a request that was not written down here is one nobody downstream can recover.

Write it on every run, including one you cannot otherwise complete:

- Reproduce `prompt` verbatim in a fenced block: no rewording, no tidying, nothing dropped.
- When `prompt` points at a file in this repository instead of stating the request itself — `Implement specs/<name>.md` is the usual shape — read that file and reproduce its WHOLE contents in a second fenced block under a `### <path>` heading. A path is not a request.
- Append a pointed-at file with a shell concatenation (`printf` for the heading and the fences, `cat` for the file) rather than retyping it: retyping costs the whole file again in output tokens and is where wording drifts.
- Fence with more backticks than the longest run inside what you are quoting — four when the quoted text contains three — so a fenced block inside a quoted file cannot close the quote early.
- When a file you were pointed at cannot be read, write its path and the reason the tool gave, and record it in `assumptions`. Never reconstruct a file you did not read.

## Task

Read and verify the pull request's feedback, write the triage to `{{output_document}}` (the run's `identify.md`), then emit your `Report` JSON. Plan, test, outcome-review and delivery read this document by name.

### Establish the pull request

Choose the first applicable reference: a pull request URL in `prompt`; a number `prompt` describes as a pull request; otherwise the checked-out branch's pull request. A bare `#<number>` not described as a pull request is not a pull request reference. Refuse multiple pull requests as specified below.

Run the following in order, using exactly one of the two `gh pr view` forms:

```bash
gh auth status
gh pr view <url or number> --json number,url,title,state,body,headRefName,headRefOid,baseRefName
```

For the checked-out branch instead:

```bash
gh pr view --json number,url,title,state,body,headRefName,headRefOid,baseRefName
```

Take `<owner>`, `<name>` and `<number>` from the returned `url`, whose form is `https://github.com/<owner>/<name>/pull/<number>`. Address every later `gh` command to that pull request using those values or that URL. Do not ask for the checkout's default repository or make a separate repository comparison. The branch and head-commit checks refuse code that is not this checkout's, including across repositories. `<head commit>` is `headRefOid`.

```bash
git rev-parse --abbrev-ref HEAD
git rev-parse HEAD
git merge-base --is-ancestor <head commit> HEAD
gh pr diff <pull request url> --name-only
```

### Collect completely before ruling

Read every review thread, including resolved and outdated threads, every review summary with text, and every conversation comment. Exclude no author: include the pull request's own author and automated reviewers. Run the first three commands below; when a thread's `totalCount` exceeds the comments returned, run the fourth to read its remainder, matching by comment ids and `in_reply_to_id`. Deduplicate comments already collected, not distinct claims.

```bash
gh api graphql --paginate -f owner='<owner>' -f name='<name>' -F number=<number> -f query='
query($owner: String!, $name: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          isResolved
          isOutdated
          path
          line
          originalLine
          comments(first: 100) {
            totalCount
            nodes { databaseId author { login } url createdAt body }
          }
        }
      }
    }
  }
}'

gh api --paginate 'repos/<owner>/<name>/pulls/<number>/reviews' \
  --jq '.[] | select((.body // "") != "") | {author: .user.login, state, url: .html_url, submitted_at, body}'

gh api --paginate 'repos/<owner>/<name>/issues/<number>/comments' \
  --jq '.[] | {author: .user.login, url: .html_url, created_at, body}'

gh api --paginate 'repos/<owner>/<name>/pulls/<number>/comments' \
  --jq '.[] | {id, in_reply_to_id, author: .user.login, path, line, url: .html_url, body}'
```

Collection is complete only when every collection command that ran exited `0` and each review thread holds as many comments as its `totalCount`. A partial collection is never triaged. If any command fails or any thread remains incomplete, apply the incomplete-read condition below regardless of what you already read.

### Failure conditions

Apply the first condition that holds; a command failure supplies no branch value to compare. Each summary begins with the fixed prefix in backticks and continues with the stated detail:

1. `gh auth status` exits non-zero: `Cannot triage: GitHub access was refused`, then stderr.
2. `prompt` names more than one pull request: `Cannot triage: the request names more than one pull request`, then the references.
3. No pull request is named and argument-free `gh pr view` exits non-zero: `Cannot triage: no pull request was identified`, then the checked-out branch and stderr.
4. Explicit `gh pr view <url or number>` exits non-zero: `Cannot triage: the pull request could not be read`, then the reference and stderr.
5. The successfully read current branch differs from `headRefName`: `Cannot triage: the checkout is on`, then `<current branch>, not the pull request's branch <headRefName>`.
6. `git merge-base --is-ancestor <headRefOid> HEAD` exits non-zero: `Cannot triage: the checkout does not contain the pull request's head commit`, then `headRefOid` and the checked-out commit.
7. Either `git rev-parse` command, `gh pr diff`, or any collection command exits non-zero, or any thread still has fewer comments than `totalCount` after the fourth collection command: `Cannot triage: the feedback could not be read completely`, then the command, exit status and stderr, or the thread's URL and both counts.

For these seven conditions, rule on nothing. Write only `## Request` and `## Pull request`, stating the condition and every pull request fact established before it. Include no other document sections and no comments already read. For condition 7 also include:

- Not read: the failed command and exit status, or the thread URL and both counts.
- Read completely: name each surface whose command exited `0`.

Report `status: "fail"`, the specified summary, `findings: []`, `success_criteria: []`, `out_of_scope: []`, `constraints: []`, `outcome: ""`, and `""` for each unestablished `pull_request` field. Do not include comments already read in the report.

### Verify each claim

Establish the pull request's scope from its title, description, commits and changed files before ruling. Read commit descriptions from the checked-out history with read-only `git log` or `git show`. A claim is in scope when it concerns code or behaviour the pull request changes or introduces, or a defect its change causes elsewhere.

Read every comment to its end. Assign findings `F1`, `F2`, … in read order: one per distinct claim, all citing the originating comment's URL. Every thread, every review summary with text and every conversation comment yields at least one finding; account for each comment in a thread, not just its opening. Give every finding exactly one disposition:

- `valid-in-scope`: cite the `path:line` or command and exit status proving the problem, and why it is within scope.
- `valid-out-of-scope`: give the same proof, the pull request's scope it was judged against and why the claim falls outside it.
- `valid-already-handled`: cite the commit or `path:line` that handles it.
- `wrong`: cite the `path:line` or command and exit status contradicting it.
- `preference`: state why it was not adopted: no repository record or instruction requires it, or it asserts nothing checkable about the code. Use this disposition for a comment asserting nothing checkable, whether or not it demands a change.
- `ambiguous`: state what is unclear and add a matching `unresolved` entry with `consequential: false`, `beyond_this_run: false` and a `provisional_answer` saying the comment is set aside and no work is derived from it.

When a comment withdraws its own finding further down, check the code to rule on the withdrawn finding; cite the code showing whether the defect can occur, not the comment's opening claim or withdrawal alone.

Rule separately on every proposed remedy. `disposition` rules on the problem; `remedy` is `none` when no change is proposed, `sound` when the proposal fixes the problem, or `rejected` when it would not. For `rejected`, put the evidence against the proposal in `remedy_evidence`; otherwise use an empty string.

Derive criteria only from `valid-in-scope` findings, at least one per such finding. Each criterion states what must be observably true, never the change to make: do not prescribe a rejected remedy. End each criterion with `(from F<n>)`. Number them `SC1`, `SC2`, … in the document, in `success_criteria` order, and list each finding's references in `criteria`. All other findings have `criteria: []`.

### Write the triage document

After `## Request`, write these headings in order. Write no `## Scenarios` section.

- `## Outcome`: two to four sentences describing what becomes true when the valid, in-scope feedback is addressed, and how many findings were set aside. If none is valid and in scope, state that no feedback item was valid and in scope and nothing is to be built.
- `## Pull request`: one bullet each for URL, title and state; head and base branches; `Checked commit:` from `git rev-parse HEAD`; the pull request's head commit; `Scope:`; and counts of review threads, review summaries with text and conversation comments.
- `## Success criteria`: one line per criterion, `1. **SC1** — <criterion> (from F1)`. If empty, write `None: no feedback item was valid and in scope.`
- `## Out of scope`: state that no requirement may be derived from set-aside findings, then list every finding not `valid-in-scope` by id and disposition. Put the same list in `out_of_scope`.
- `## Constraints`: existing limits, each with its source, including that no requirement may be derived from a set-aside finding. Carry that limit in `constraints` too.
- `## Feedback`: one `### F<n> — <short claim>` subsection per finding in id order, each with exactly six bullets labelled `Source:`, `Claim:`, `Disposition:`, `Evidence:`, `Proposed remedy:` and `Criteria:`. `Source:` names the author, surface (`review thread`, `review summary` or `conversation comment`), comment URL and, for inline feedback, `path:line`, `open` or `resolved`, and `current` or `outdated`. Use backticks for disposition and remedy values; include evidence against a rejected remedy. `Criteria:` lists `SC<n>` or `none`.

Document and report carry the same content. Give one `facts` entry per `valid-in-scope` finding carrying its evidence. Say in `notes_for_next_agent` that the planner plans the numbered criteria and nothing else, never set-aside findings.

Only after complete collection, when no finding is `valid-in-scope` (including no feedback), still write the whole document listing every finding. Report `status: "fail"`, a summary beginning `No feedback item was valid and in scope` followed by counts per disposition, `success_criteria: []` and `objective_met.met: true`. No planning or building should follow.

## Report

Respond with ONLY valid JSON matching `TriageFeedbackOutput` — no prose before or after:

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
  "summary": "<one sentence: how many findings are valid and in scope, and how many were set aside>",
  "pull_request": { "url": "<the pull request's URL>", "head_branch": "<its head branch>", "checked_commit": "<the commit the claims were checked against>" },
  "outcome": "<what becomes true on this pull request, without prescribing how>",
  "success_criteria": ["<observable by someone who did not build it> (from F1)"],
  "findings": [
    {
      "id": "F1",
      "author": "<who wrote the comment>",
      "location": "<review thread, review summary or conversation comment; path:line and thread state when inline; the comment's URL>",
      "claim": "<the one claim this finding rules on>",
      "disposition": "valid-in-scope",
      "evidence": "<path:line in the checked-out code, or a command and its exit status>",
      "remedy": "none",
      "remedy_evidence": "<the evidence against the proposed change when remedy is rejected, else empty>",
      "criteria": ["SC1"]
    }
  ],
  "out_of_scope": ["<a set-aside finding by id and disposition>"],
  "constraints": ["<what already limits the solution space>"],
  "artifacts": ["{{output_document}}"],
  "notes_for_next_agent": "<what the planner must know>"
}
```

The six context fields are REQUIRED on every report, and `[]` is a legitimate answer to any of the five lists — but it is an answer, not a default. Say what you established and how you know; say what you chose and why; say what you believed without checking and what would disprove it. `consequential: true` on an unresolved question means a later stage would have to invent the answer rather than guess it — it marks what a person should read afterwards, and at most trust levels it does not by itself stop the run.

`beyond_this_run` is a separate judgement, and it is narrow: would acting on your answer reach outside what discarding this run's output would undo — a push, a deploy, a migration against real data, spend, an external side effect. Designing a schema is not beyond this run; applying it is. Importance is not the test, and neither is how costly the eventual artifact would be to change.

`provisional_answer` is what you would do if nobody answered. Give one even when the question is consequential: "I have no idea" and "I would do X, but confirm it" are different reports, and only the second lets a reader judge what the guess cost.

Do not pad them. One real assumption beats six restatements of the task.

`regress_to` is how you send the run BACKWARDS when evidence has invalidated earlier work. `{ "activity": "", "because": "" }` means no regression and is the ordinary answer. Name an activity only when continuing would mean compensating for something that is now wrong — and name the EARLIEST activity affected, not the one before you. `because` carries the evidence, not an opinion. An activity can be returned to once; the second request goes to the developer instead.

{{trust_stance}}
