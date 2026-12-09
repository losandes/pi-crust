# Prepare the request from a session

Load this cookbook when the developer asks to build or log what this session explored or decided. A request arriving without that discussion goes through [prepare-the-request.md](prepare-the-request.md). Do no new research while drafting; use the session's evidence and check that it remains citable.

## Before drafting

While the change is being discussed, research read-only, change no files, write no plan document and start no run.

Pick the target from the developer's request: build it with `crust ship`, or log it with `crust gh-issue`. Read `crust help <command>` for syntax. Confirm from `crust list --json` that the chosen Lifecycle's first Activity is `identify`. If it is not, say so and write no request text for it; a repository can redefine a Lifecycle.

Use `crust config` to see which layer supplies `identify`'s prompt directory. When it comes from the machine or repository layer, read that configuration's `system.md` and `user.md`: the facts below may no longer hold. Do not read the package's prompts. With the shipped prompts:

- `identify` copies the request text verbatim into the Request section of its document. In an issue-logging run that document becomes the issue body, so every word is for a future reader. In a build run, the pull request summary is built from the outcome rather than the request; neither its Activities nor its readers saw this session.
- `identify` turns a problem into an outcome, success criteria, scenarios, scope and constraints. It is told not to name files, modules or algorithms in the outcome or criteria. A prescribed solution makes it infer the problem, and that guess becomes an assumption.
- `identify` sorts statements into evidenced facts, falsifiable assumptions, unresolved questions, sourced constraints and out-of-scope items. Separating them now avoids promoting an inference to a fact.
- `identify` writes one document and changes no source. An issue-logging run builds nothing; in a build run the Lifecycle decides what builds. Instructions about reproducing, testing or committing address the harness, not this Activity.

## Sort what the session knows

| Kind                                                              | Carry it as                                                   |
| ----------------------------------------------------------------- | ------------------------------------------------------------- |
| Observed — a command ran or a file was read                       | A fact with its source                                        |
| Inferred — a conclusion from reading, not reproduced              | An inference explicitly not yet demonstrated                  |
| Unknown — something not established                               | An open question                                              |
| Decided — a boundary or rejected option the developer chose       | A constraint or out-of-scope item attributed to the developer |
| Requested solution — the developer required a particular approach | A requirement attributed to the developer                     |
| Suggested solution — an approach the agent proposed               | A possible approach, not a requirement                        |

List open questions and ask them before writing. Invite the developer to say when the answers are complete; carry any remaining question as something for `identify` or `plan` to decide. With no open questions, proceed.

## Write in this order

1. The outcome wanted: what becomes true, without prescribing an implementation.
2. The problem or concept: who is affected and what goes wrong, in their vocabulary; lead the explanation with the consequence, not the mechanism.
3. The evidence: paths and symbols, whether observed or inferred, and the session or pull request where they were found.
4. Questions for `identify` or `plan`, phrased so they can settle them.
5. Possible approaches, only if the session produced them and the developer approved them, explicitly not requirements.
6. Existing or developer-decided constraints with their sources, and out-of-scope items readers might assume are included.

Length follows the content. Use paragraphs or short headed sections, and omit empty items. Make the text self-contained: no references to an earlier message or item number. Cite committed content only; include essential content directly when no citable file exists. Prefer a path plus a symbol over a line number. Give a commit or pull request when using line numbers, and name the branch or pull request when evidence is not on the default branch.

Do not address the harness, make the fix the ask, or write the plan. Carry an implementation choice as a constraint only when the developer required it.

Common faults to remove from a first draft:

- It addresses an agent the Lifecycle never runs.
- It makes the fix the request.
- It leads with a mechanism rather than the consequence.
- It presents an inference as a finding.
- It cites line numbers that will drift.

## Verify each citation

For each cited path, run these ordinary Git commands in the repository the request concerns:

```sh
git ls-files --error-unmatch -- <path>
git check-ignore -q -- <path>
git status --porcelain -- <path>
```

Require exit `0` from the first command, exit `1` from the second, and no output from the third. Verify a cited line number is no greater than the file's length by reading the non-ignored file or counting its lines. Reconcile a dirty path with what a committed reader will actually see. These are the agent's own checks, not a deterministic citation check.

These checks cannot establish whether the text states a problem rather than a solution, whether a claim was observed or inferred, whether a backticked symbol exists, whether a developer decision survived, or whether the text is self-contained. Compare claims and decisions with the session, read the text as a new reader, and search for each symbol with `git grep` before citing it.

## Show and wait

Show the request text in a fence, using four backticks if it contains three. Name the target Lifecycle and any non-default configuration the developer selected. For `crust ship`, show the current branch, obtained with `git branch --show-current`. Delivery refuses to push from the base branch and creates no branch: a run launched there builds and stops at delivery. A topic branch, for example through `git worktree add <path> -b <topic>`, is the developer's choice.

Wait for the developer's word. If they asked only for the text, deliver it and stop. Write it to a file only if asked, and disclose if their chosen location is ignored.

After authorization, pass the text through a quoted heredoc:

```sh
crust ship "$(cat <<'REQUEST'
<the prepared request text>
REQUEST
)"
```

For logging, use `crust gh-issue` in place of `crust ship`. Continue with [launch.md](launch.md) for keeping the command running and capturing its run identifier, then [watch.md](watch.md).

## After an issue is opened

Give the developer the issue URL and state these next steps without launching them:

1. Read the issue and correct its outcome or criteria where needed. Preserve the `> _Handoff: Identify_` and `> _End of handoffs_` markers used to separate imported content.
2. Work on a topic branch; delivery does not push from the base branch.
3. Start from the approved outcome with `crust ship-outcome --import '<issue URL>'`. Import hands the identification document to planning instead of identifying it again.
