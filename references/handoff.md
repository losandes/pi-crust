# Handoff Reference

The envelope schema, the two-channel output contract, and the session directory layout — how context transfers in code, not in conversation.

## Two output channels, exactly

An agent may produce output in two ways and no others:

1. **Reference files** written into `context_handoff/` — plans, notes, artifacts for the agents that follow.
2. **A final valid-JSON response** — the envelope, its direct response and nothing else.

Code does the rest: parse the response against the output type the call declared, persist it as `envelope.json`, and inject it into the next agent's user prompt.

## Envelope schema

Every output type extends `envelopeBaseSchema`:

```ts
export const envelopeBaseSchema = z.object({
  status: z.enum(['success', 'fail']),       // the only required field
  summary: z.string().default(''),           // one sentence: what happened
  artifacts: z.array(z.string()).default([]), // paths written, usually in context_handoff/
  notes_for_next_agent: z.string().default(''), // what the next agent must know
})
```

`status` is load-bearing: an envelope that parses but reports `status: 'fail'` throws, failing the activity run. An agent declaring its own failure is not a successful activity run.

The starter types in `lib/contracts/src/envelope.ts`, each paired with a spec the call site passes as `outputType:`:

```ts
// genericOutput  — the base, unchanged: a fallback for an agent with no sharper
//                  contract yet.

planOutputSchema = envelopeBaseSchema.extend({
  commit_message: z.string().default(''),     // git subject for the PLAN FILE itself
})

buildOutputSchema = envelopeBaseSchema.extend({
  changed_files: z.array(z.string()).default([]),
  commit_message: z.string().default(''),     // consumed by the git commit activity run
  disputes: z.array(disputeSchema).default([]),  // {finding, evidence, reason}
})                                            // a revise's answers that were not fixes

scoutOutputSchema = envelopeBaseSchema.extend({
  findings: z.array(scoutFindingSchema).default([]),  // {file, note}
})

reviewOutputSchema = envelopeBaseSchema.extend({
  approved: z.boolean().default(false),       // the verdict; status is only "did it run"
  findings: z.array(reviewFindingSchema).default([]), // {requirement, met, evidence}
  blocking: z.array(z.string()).default([]),  // what must change before approval
})
```

`commit_message` defaults to empty, so a git activity run consuming it always needs a fallback — see `cookbooks/create_lifecycle.md`.

**Each `commit_message` describes its own agent's work product, never the next one's**: `planOutput`'s covers the spec file and `buildOutput`'s the code. A chain that commits once can use whichever fits; a chain that commits more than once needs both, and reusing one agent's sentence for another's diff is how a commit log starts lying.

There is no test output type: running the repository's checks is a `kind: 'code'` activity run, and its `TQualityResult` reaches the next agent as a `VerifyOutput` built by `verificationEnvelope`.

The envelope is a **manifest of claims**. Gates verify those claims after the fact — declared artifacts exist and are non-empty, declared changes appear in the diff, declared tests actually pass. See `cookbooks/update_modules.md`.

## The typed-output rule

**Every agent call passes a concrete output type**, and the agent's final JSON is parsed against exactly that type. No untyped handoffs.

```ts
const plan = await activity run(planParams, (ph) =>
  callAgent(run, ph, {
    outputType: planOutput,
    prompt,
  }),
)
```

Keep the output contract synchronized in the same change:

1. The schema and published spec in `packages/crust/src/lib/contracts/src/envelope.ts`.
2. The JSON example in each affected prompt's `## Report` section, including revision templates.
3. The binding: `output` in an Activity's TOML table and `outputType:` at direct agent call sites. Search for the spec name to find its consumers.

Field names are snake_case on the wire. The prompt asks for the shape; the schema enforces it. Derive a spec's correction-field list from its schema rather than maintaining another copy.

**Parse failure is not a restart.** If the response doesn't parse or doesn't validate, the harness re-prompts the **same session** with a correction naming the required fields — bounded by `JSON_FIX_ATTEMPTS` in `execute-agent.ts` (2). Gate violations do NOT: a failed gate re-runs the Activity as its own Activity Run, with the violations in its prompt, bounded by the Activity's `attempts`. A cold restart would throw away the context that produced the near-miss.

In v1 there is no separate continue call to make: `data/pi-agent.ts` passes `--session-id`, which pi treats as create-or-continue, so running an agent and continuing it are the same call with the same id. Before parsing, the harness also tolerates a fenced `json` code block or prose wrapped around the object — but the prompt still asks for bare JSON, and every failed attempt is persisted as an invalid envelope row.

## Review and revision

A chain ending in reviewing Activities (`output = "reviewOutput"`) sends their blocking findings back to the Activity that wrote the work. The writer must fix every finding or answer it in `disputes` with evidence; every reviewer rules again after a revision.

For the writer, gate retries, revisions and regressions share its instance's `attempts`, including its first execution. Disputes have three constraints:

- A finding decided by a declared repository task must be fixed, not disputed.
- Each dispute quotes the finding and provides a `path:line` or a command with its exit status; `disputes_supported` rejects unsupported answers.
- A finding repeated without new evidence on either side ends the loop and writes `context_handoff/disputes.md` for the developer. The harness counts repeats in a persisted ledger; neither agent decides when to end the argument.

A person's reject at acceptance is recorded as a round in the same group's dispute ledger, with the person's text as its findings. The writer revises and every review checks the result again; approving reviews continue to delivery without another acceptance wait. A person is not asked again in that round.

The reviewer rules that apply to a person are:

- A rejection names a problem: reject requires text at acceptance.
- The writer answers every finding, including the person's, with a fix or a dispute carrying a `path:line` or a command and its exit status; `disputes_supported` still checks it.
- A finding decided by a declared repository task is fixed, not disputed, because the task's exit status decides it.
- The round spends one attempt of the writer and one of each review; a round the existing budget cannot cover is not started.

The rules that do not apply are:

- Evidence on the finding itself: a person's text is free prose without requirement and evidence fields to validate, and the person is who the run answers to.
- `verdict_consistent`: a person reports no `approved` field or findings list for a verdict to contradict; the reject is the verdict.
- The repeat rule: the person is not asked again, so their finding appears in one round and cannot repeat. The harness keeps comparing the agent rounds on either side of it.

## Injecting the previous envelope

`data/prompt-files.ts` renders the agent's `user.md`, substituting:

| Placeholder               | Value                                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{{prompt}}`              | the engineer's ask (or the workflow's per-call prompt)                                                                                               |
| `{{previous_envelope}}`   | the upstream envelope JSON, from `callAgent(..., { previous })`                                                                                      |
| `{{context_handoff_dir}}` | absolute path to this session's `context_handoff/`                                                                                                   |
| `{{changed_files}}`       | the paths this call is about, one per line, or `(none)`                                                                                              |
| `{{change_base}}`         | where the change is: the scope `--scope` named, the commit the run started from with the command for reading it, or `(the uncommitted working tree)` |

A `user.md` declares one h3 per incoming datum, then the task, then the output contract:

````markdown
# Scout Task

## Variables

### prompt

{{prompt}}

### previous_envelope

{{previous_envelope}}

### context_handoff_dir

{{context_handoff_dir}}

## Task

Find what `prompt` asks about. Write findings into `context_handoff_dir`, then emit your `Report` JSON.

## Report

Respond with ONLY valid JSON matching `ScoutOutput` — no prose before or after:

```json
{
  "status": "success",
  "summary": "<one sentence on what you found>",
  "findings": [
    { "file": "src/server.ts", "note": "<why this file matters>" }
  ],
  "artifacts": ["<context_handoff_dir>/scout_findings.md"]
}
```
````

The `## Report` section shows the exact JSON shape of the declared output type — that is the agent's output contract, and it lives in `user.md` because the shape belongs to the *use*, not the identity. The matching `system.md` stays static: Purpose + Instructions only.

## Session directory layout

The run directory is resolved by id using the [recorded placement](observability.md#where-a-runs-files-are), with earlier flat runs left in place.

```text
<data-dir>/sessions/<repository path>/{run_id}/
├── agent_map.json          agent name → coding-agent session_id + model
├── context_handoff/        the ONE place agents write files for the agents that follow
└── {agent_name}/
    ├── prompts/            exact prompts sent (system.md + user.md), saved before execution
    ├── pi_sessions/        pi's own session state for this agent
    ├── raw_output.jsonl    full JSONL stream from the coding agent, appended live
    └── envelope.json       the final valid-JSON response — captured, validated, persisted by code
```

`startSession(cfg, runId)` mints or joins the id and creates these dirs. One `context_handoff/` per session, shared by every agent — the single location for cross-agent files.

## agent_map.json and resuming

```json
{
  "planner": {"session_id": "crust-a1b2c3d4-planner-9f2e",
              "model": "google/gemini-3.6-flash", "coding_agent": "pi"},
  "builder": {"session_id": "crust-a1b2c3d4-builder-71ac",
              "model": "google/gemini-3.6-flash", "coding_agent": "pi"}
}
```

This map lets a later workflow rejoin each agent's **existing context window**. Use `crust run "<prompt>" --activities build --run-id a1b2c3d4` to join that session.

The map records the model each session was created with. If config drift changes an agent's model, that agent starts a **fresh** session and the map is updated — never a bad resume. `agent_sessions` in `crust.db` is the queryable mirror of this file.

**Files are the raw record; the db is the queryable mirror.** Losing `crust.db` loses nothing that can't be rebuilt from `raw_output.jsonl`, `envelope.json`, and `agent_map.json`.

## When an envelope is written

`executeAgent` persists both the `envelopes` row and `{agent}/envelope.json` as soon as the response validates against the declared schema, before gates rule on it and on each correction round. A terminal gate failure therefore retains the agent's report.

`valid` means *parsed against the declared schema*. Gate verdicts live separately in `gate_results`.

## Importing referenced work

Every run command accepts repeatable `--import <source>`. The engine records one import Activity Run after the request and before the first Activity, on every Lifecycle and ad hoc chain. No import option means no import step or envelope, even when the request mentions an issue or markdown path. `--resume` replays a successful import's saved envelope without reading any source again.

Sources are `#150` or a GitHub issue URL, a path ending in `.md` (case-insensitive), the eight-character lowercase hexadecimal id of an earlier run, or a pi conversation named by a full session UUID, a pi-crust session id or a `.jsonl` path. A pi-crust session id is the id a run gave one of its agents' conversations, with the form `crust-<run id>-<agent>-<four hex characters>`, for example `crust-458c6e45-identify-fb55`. Issues must belong to the repository `gh` resolves for the run. Relative document paths resolve against the repository root. Identical resolved sources are imported once. One distinct conversation is allowed, together with other source kinds. Session UUIDs search directly in `PI_CODING_AGENT_SESSION_DIR` and one directory below it, defaulting to `~/.pi/agent/sessions` when unset or blank; pi's `sessionDir` setting is not read. Pi-crust session ids search the `pi_sessions` directory of every agent of every run recorded in the trace database the command uses, with run directories beneath `sessions` in its data directory; the pi session store is not searched for them. An id held by more than one run, as after a branch that copied its conversations, is refused; name the file by its `.jsonl` path instead. Conversation paths resolve against the repository root. Request text is separate: a positional stays text, `--file <path>` reads the request, and at least one import permits an empty request.

A conversation branches into the first Activity that executes, not an Activity carried from another run. A concurrent first executing Stage, non-agent first Activity, non-pi agent or absence of an executing Activity is refused before the run starts. The first agent keeps its own prompts and configured model, and forks only while its session file does not exist; retries and resumes continue that session. The source is never written. A conversation contributes no handoff file; later Activities receive only the usual handoffs. `crust report <run-id>` and the visualizer show the source path, source session id, digest, forked session id and target agent. A changed model on resume branches again and requires the source file; the import record retains the originally reserved id. Inherited instructions can conflict with the Activity role, and the conversation increases paid context; neither risk is solved by importing.

An earlier run in any status supplies all its handoff documents, including `steering.md`, byte for byte without changing the source run. Standing successful Activities are replayed with their envelopes; Activities that did not succeed execute. Only one earlier run can be imported. Each run links to the other in the visualizer, and the import block lists source provenance and imported files. Carried envelopes remain unchanged, including their original artifact paths.

Handoff documents are recognised by these markers, outside fenced code blocks:

```text
---
> _Handoff: Identify_
---

<identify output>

---
> _Handoff: Plan_
---

<plan>

---
> _End of handoffs_
---

<provenance or other notes>
```

To post a plan in a comment as a plan rather than an appended comment, surround it with the `Handoff: Plan` divider and the end marker shown above. Labels resolve by Activity name, alias or handoff-document basename. A section for an annotating Activity, an unknown label, an Activity with no document, or an Activity this run will execute is kept aside rather than attributed. Marker lines and adjacent blank lines are removed; the document's remaining text is not reworded or reordered, and internal line endings are preserved.

Attributed sections become the Activity's established handoff file, such as `identify.md`, `plan.md` or `diagnosis.md`. The latest posted version wins; earlier versions are retained as unattributed material and all versions are recorded. An unmarked description or document becomes `imported-work.md` byte for byte. Text outside sections and anything that cannot be attributed goes to `imported-unattributed.md`, labelled with its source and reason. Existing files are never overwritten. The envelope also lists work documents already present when an import runs.

Every issue comment is read and recorded with its author, author association, address, posting time and last-edited time. Comments from `OWNER`, `MEMBER` or `COLLABORATOR` authors may supply sections. A trusted comment without sections is appended below an `Issue comment` divider to the first earlier imported document containing a question code it cites, or to the most recently posted earlier document otherwise. Answers below that divider supersede provisional answers to the same question codes. Comments from other associations, blank comments and comments with no eligible target stay in unattributed material, not in the work documents.

`crust report <run-id>` shows the reference as written, the source address and read time, the issue's updated time, every document and version, and every comment's placement. For document sources it also shows the SHA-256 digest, commit at `HEAD` and whether the bytes differed from it. The files and envelope are the version this run implements; Activities should not fetch the source again.

Before any file is written, imports that would create the same handoff document stop with both source names and the destination path. `imported-work.md` follows this collision rule. Labelled unattributed blocks from text sources combine in `imported-unattributed.md`; an existing copy, or one brought by a run source, is kept unchanged. Existing files never collide because they are not writes.

Unreadable sources, cross-repository issues, pull requests, protected documents and non-conversation sources with no usable document or carried Activity stop before any agent starts. Text writes happen first, followed by run seeding. A failed write or seed removes only files this invocation created; a failed cleanup names every path the operator must remove before retrying.

For example, `crust ship-outcome --import '#150'` imports an issue; `crust run --import deadbeef --import notes/review.md --activities plan,build` combines a run and a document when their destinations do not collide. No configuration edit enables importing. An existing Lifecycle that names `import` must remove that entry; configuration updates never rewrite a repository's own declarations.

## How a activity run is replayed

`--resume` skips a activity run already recorded successful for the session and replays its result instead. Three sources, one per kind:

| Activity Run kind            | Replayed from                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| agent                        | `{sessionDir}/{agent}/envelope.json`, parsed against the Activity's spec                               |
| code                         | the `step_result` payload, except the engine-inserted import, which replays its saved envelope history |
| git (commit, change capture) | the recorded sha, or simply re-captured — a diff is deterministic and free                             |

Two rules hold this together:

- **A skipped activity run opens no new activity run row.** The trace already holds the successful one; a second would corrupt the completed set the next resume reads, and the reporter and resume would start to disagree.
- **An Activity Run's verdict is not its status.** A review that ruled against the work succeeded at its job; what failed is the work. `finish(accepted:)` settles the run, and the Activity Run stays green.

A missing `envelope.json` on a replayed agent activity run is an error naming the exact path and both ways forward — drop `--resume`, or run that Activity alone. It is never a silent `previous: undefined`.
