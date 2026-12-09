# Prompt from a Session

Turn what a session established into a prompt for the `identify` Activity, then launch the Lifecycle that starts with it. Use this when the engineer explored a concept, a gap or a problem in this session and now asks to `ship` it or to log it with `gh-issue`. A one-line request that arrives without a preceding discussion goes through [How to Prompt for the Engineering](how_to_prompt_for_the_eng.md) instead.

The session holds decisions, evidence and rejected options that `identify` never saw. A short translation of the last message drops them, and `identify` then decides them again without the evidence. This cookbook carries them forward.

The discussion may have happened before this skill was loaded, or inside it under [Discussing a run before it launches](../SKILL.md#discussing-a-run-before-it-launches). Either way, do no new research here. What the prompt cites was found in the discussion; Step 5 checks that it is still there and committed.

## Pick the target

| The engineer asked to                                                                      | Target     | The Lifecycle that runs                                                                 |
| ------------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------- |
| Build it: `ship`, "start a ship run", "kick it off"                                        | `ship`     | `identify`, `plan`, plan reviews, `build`, build reviews, `gh-pull-request`             |
| Log it: `gh-issue`, "log this as an issue", "file that for later", "identification prompt" | `gh-issue` | `identify`, then `gh-issue`, which opens an issue and changes nothing in the repository |

When the engineer named a Lifecycle, that is the target. Confirm with `crust list` that it still starts with `identify`; a repository can redefine it. When it does not, say so and stop rather than writing a prompt for an Activity that will not read it.

## Step 1 — Read what Identify does with the prompt

Read `system.md` and `user.md` from Identify's effective prompt directory, shown by `crust config`; the package defaults are `packages/crust/src/prompts/identify/`. Follow [prompt resolution](../packages/crust/docs/config.md#prompts) for configured directories. These facts about the shipped prompts shape everything below:

- **The prompt is copied verbatim** into the `## Request` section of `identify.md`. In `gh-issue`, the `gh-issue` Activity copies that document into the issue body, so every word is published for a person reading GitHub months from now. In `ship`, `gh-pull-request` builds the pull request summary from `identify.md`'s `## Outcome`, not from the request; the readers are `identify`, `plan` and the reviewers in this run. Neither set of readers saw the session.
- **Identify turns a problem into an outcome, success criteria, scenarios, scope, and constraints.** It is told not to name a file, module, or algorithm in the outcome or criteria. A prompt that states a solution makes Identify reverse-engineer the problem from it, and that guess is recorded as an assumption.
- **Identify sorts statements** into facts (with evidence), assumptions (with what would disprove them), unresolved questions, constraints (with their source), and out of scope. A prompt that already separates these is classified correctly. A prompt that blurs them leads Identify to treat an inference as a fact.
- **Identify writes one document and changes no source.** In `gh-issue` nothing builds at all. In `ship` the Lifecycle decides what builds. Instructions such as "do not commit", "reproduce in `mktemp -d`", or "run the tests" address the harness, not Identify.

## Step 2 — Establish what the session actually knows

Before writing, sort what the conversation produced:

| Kind               | Example from a session                                                | How the prompt carries it                                            |
| ------------------ | --------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Observed           | A command was run, a file was read, and its output or content says X  | State it as a fact and name the source                               |
| Inferred           | "Reading the code, a committed edit would appear in neither snapshot" | Say it was inferred and has not been reproduced                      |
| Unknown            | "Whether the path policy already blocks this"                         | List it as an open question                                          |
| Decided            | The engineer chose a scope boundary or ruled an option out            | State it as a constraint or out of scope, attributed to the engineer |
| Requested solution | The engineer said "it must use X"                                     | State it as a requirement and attribute it to the engineer           |
| Suggested solution | The agent proposed X while discussing it                              | Label it as a possible approach, not a requirement                   |

Do not upgrade an inference to a fact to make the prompt sound decisive. The issue, or the run, is the record that later work will trust.

## Step 3 — Address open questions

List the questions the prompt would hand to a later Activity, and ask the engineer them now. Tell the engineer to say "write it" when they are done answering; any question still open goes into the prompt for `identify` or `plan` to decide. If there are no open questions, move on to Step 4.

This step matters more for `ship`. At the default `medium` trust level, `identify` and `plan` answer a question themselves whenever they can defend an answer, and the run continues through the build and the pull request on that answer ([the trust dial](../packages/crust/docs/config.md#the-trust-dial-has-four-behaviours-so-it-has-four-names)).

## Step 4 — Write the prompt

Include, in this order:

1. **The outcome wanted**: what becomes true when this is resolved, without naming an implementation.
2. **The problem or concept**: who or what is affected and what goes wrong, or what the concept refined in the session means, in the vocabulary of the people affected. Lead with this, not with the code.
3. **The evidence**: the paths and symbols involved, and how they were found (observed or inferred, and in which session or pull request).
4. **For identify or plan to decide**: open questions, phrased so a later Activity can settle them.
5. **Possible approaches**, only if the session produced them and the engineer approved them, each explicitly marked as not a requirement.
6. **Constraints** that already exist or that the engineer decided, each with its source, and **out of scope** items a reader could reasonably assume are included.

Rules:

- **Length follows the content, for either target.** Use a paragraph or a short headed section per item above, and leave out an item the session produced nothing for. A concept refined over a session has more distinctions than one paragraph holds, and the launch in Step 6 passes the prompt through a heredoc, so nothing has to paste cleanly.
- **Make it self-contained.** Do not refer to "the gap above", "as discussed", or "#3". The reader has only the prompt.
- **Cite committed content only.** A gitignored or untracked file does not exist for the issue reader, and may not exist for the run, which can execute in a worktree that lacks it. A prompt that says "Implement `specs/x.md`" when `specs/` is ignored publishes a path to nothing. Put the content in the prompt itself.
- **Prefer a path plus a symbol name over a line number.** Line numbers drift with the next commit. Add one only with the commit SHA it refers to, or when the pull request it comes from is named.
- **Name the default branch, branch, or pull request** when the evidence exists only there. Code on an unmerged branch is not on the default branch.
- **Do not address the harness.** No "do not change files", "investigate and report", "use the reviewer", or "then commit". The Lifecycle decides what runs. Describe the problem and what the work must establish.
- **Do not write the fix as the ask.** "Replace X with Y and add tests" is a build instruction. Unless the engineer required it, state the outcome and offer the fix as a possible approach.
- **Do not write the plan.** HOW belongs to `plan`, unless the engineer specified it, and then it is a constraint carried word for word.

## Step 5 — Run the check (blocking)

Run the citation check from the repository the prompt is about, passing the prompt on stdin so no scratch file is left behind:

```bash
bun <pi-crust>/tools/check-prompt-citations.ts - <<'PROMPT'
<the prompt>
PROMPT
```

`<pi-crust>` is this skill's own directory. The check fails when a backticked path the prompt cites is missing, gitignored, untracked, or cited with a line number past the end of the file. It warns when a cited file has uncommitted changes, because its line numbers may not match what a later reader sees. Exit 0 is clean, 1 is violations, 2 is a usage error.

## Step 6 — Show it, then launch on the engineer's word

Show the engineer, and wait for their go:

1. **The prompt**, in a fenced block, using four backticks when the prompt contains three.
2. **The target Lifecycle**, and the roster it runs on: the default unless they named one ([Run a Workflow](run_lifecycle.md#listen-for-configuration)).
3. **For `ship`, the current branch.** Delivery refuses to push from the base branch and does not create a branch, so a `ship` run launched there builds and then stops at delivery. Say so and point at `git worktree add ... -b <topic>`; creating the branch is the engineer's call.

Do not launch until the engineer says to. When they asked only for the prompt, deliver it and stop. Write it to a file only when they ask, and say so if the location they named is gitignored.

Launch with a quoted heredoc, because backticks inside a double-quoted shell argument run as commands, and without a request file, which would be an untracked file in the tree the run changes:

```sh
crust ship "$(cat <<'PROMPT'
<the prompt>
PROMPT
)"
```

Replace `ship` with `gh-issue` for that target. Launch in the background and capture the `run_id`, then observe and report through [Run a Workflow](run_lifecycle.md#observe).

## Step 7 — After a `gh-issue` run, name the next step

When a `gh-issue` run opens its issue, give the engineer the issue URL and the path from that issue to a build:

1. Read the issue and edit the outcome or criteria where they are wrong. Keep the `> _Handoff: Identify_` and `> _End of handoffs_` markers, because the next run splits the body at them.
2. Work on a topic branch, such as one from `git worktree add ... -b <topic>`; delivery does not push from the base branch.
3. Run `crust ship-outcome --import <issue URL>`. The engine's import reads the issue and hands Identify's document to `plan`, so the run plans from the outcome the engineer approved rather than identifying it again.

State these as the next step; do not launch `ship-outcome` unless the engineer asks.

## Exemplars

[prompt_from_session_examples.md](prompt_from_session_examples.md) holds two `gh-issue` prompts from the session that produced this procedure. Each is shown as first drafted and as rewritten, with what changed and why.

## What the check cannot see

- **Whether the prompt states the problem rather than a solution.** It reads paths, not intent. Re-read the prompt and ask whether Identify could write an outcome from it without guessing what the fix was meant to achieve.
- **Whether a claim is observed or inferred.** Only the session knows. Check each sentence against Step 2.
- **Whether a backticked symbol exists.** Only paths are verified. Search for each symbol name with `git grep` before citing it.
- **Whether a decision the engineer made survived.** Diff the prompt against the session: every scope boundary, requirement and rejected option they stated is still there, attributed to them.
- **Whether the prompt is self-contained.** Read it as someone who has seen only the prompt.
