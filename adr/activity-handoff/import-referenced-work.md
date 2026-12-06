---
Context: All apps
---

# Import referenced work before running Activities

## Status

accepted

## Decision

Earlier work enters a run only through repeatable `--import <source>`. Every run command accepts it. With at least one source, the engine records one import after the request and before the first Activity, independent of the Lifecycle or ad hoc chain. Without it, there is no import step or envelope. The request is never scanned. Configuration cannot define an Activity or alias named `import`, and a Lifecycle naming it is refused with instructions to remove it and use `--import`. Existing installations adopt that configuration change by hand; updates do not replace their declarations.

A source is a `#<number>` or GitHub issue URL, a markdown path ending in `.md` regardless of letter case, an existing run's eight-character lowercase hexadecimal id, or a pi conversation named by its full session UUID or a path ending in `.jsonl` regardless of letter case. Any number of sources may be given; duplicates collapse by repository and issue number, absolute document or conversation path, or run id, keeping source order. Only one distinct earlier run and one distinct pi conversation may be named. The request is the positional text or the contents of `--file`, never both. A positional path remains text. Text is optional when importing. Relative document paths resolve against the command's repository-root working directory.

A pi session UUID resolves to exactly one file directly in the session store or one project directory below it, matching `*_<id>.jsonl` case-insensitively. The store is the nonblank `PI_CODING_AGENT_SESSION_DIR` environment setting, otherwise `~/.pi/agent/sessions`; pi's `sessionDir` setting is not read. A `.jsonl` path resolves against the repository root. Missing and ambiguous references are usage errors naming the searched locations. Pi always receives the absolute path, never an id requiring an interactive lookup.

The conversation branches into the first Activity the run executes, skipping Activities carried from an earlier run. Before the run starts, refuse a concurrent first executing Stage, a non-agent first Activity, or an agent whose coding agent is not pi. A run with no executing Activity before delivery is also refused. The first agent keeps its configured model, system prompt and user prompt. It receives `--fork` only while its own session file does not exist; corrections, retries, revise rounds and resumes continue the saved session without another fork. The source conversation is only read and is never written. No handoff document or transcript is created from it; later Activities receive handoffs, not the conversation. Its import source records the absolute source path, source session id, SHA-256 digest and forked session id, with the target agent in `forked_activity`.

Import reads issues only from the run's repository, through the operator's authenticated `gh api` boundary. REST comment objects provide last-edited times that `gh issue view` does not. Documents are read from disk, uncommitted edits included, with their digest and git provenance. Protected documents stop the run rather than copying protected content into universally readable handoffs. Explicitly referenced ignored documents are supported.

Only fence-aware `Handoff` dividers attribute sections to Activities. Labels resolve by registered name, alias or handoff-document basename; headings and source filenames do not imply attribution. Filing writes an end marker, keeping the filer's attribution and provenance outside the final document. Internal text and line endings are preserved. An unmarked description becomes `imported-work.md`; unattributed material is retained and labelled rather than silently discarded.

The latest posted version of each attributed document is used, with earlier versions retained as unattributed material and every version recorded. Existing files are never overwritten. Sections for Activities the chain will execute, annotating Activities and Activities without a document stay unattributed. An import lists earlier work already in the handoff directory as present; it does not run merely because those files exist.

Every issue comment is recorded. Only comments whose authors have `OWNER`, `MEMBER` or `COLLABORATOR` association can yield work documents or be appended to them. Other comments remain labelled unattributed context. An unmarked trusted comment targets the first earlier imported document matching a question code it cites, or the latest earlier imported document otherwise. Its divider states that answers supersede provisional answers to those codes. Comments without a target stay unattributed.

An earlier run may have any status, including running. Reuse branch seeding to copy every handoff file, standing instructions included, byte for byte, skipping destinations already present. Carry every standing successful Activity Run except request and import, with its trace, envelopes and replay files; other Activities execute. Seeding into an existing run does not insert another session or replace its invocation or handoff pointer. Carried rows receive new sequence values after the import starts. Ownership events allow a re-executing Activity to replace its own copied document. Source rows and files are unchanged. The destination records the source id, and the visualizer offers links in both directions. A running source is copied at a point in time, not frozen. Carried envelopes are not rewritten, so their artifact paths still name the source run.

The import emits an `ImportOutput` envelope listing ordered sources with their provenance, documents, versions, comments and placement; each entry records which source supplied it. It becomes the initial superseding input and the first upstream history entry; carried successful Activities' envelopes follow it. No synthetic plan or identify envelope is invented. The Activity Run is `kind: code` with owner `pi-crust`, while its envelope row's agent is `import`. Agent-history replay skips code rows; import replays its own saved envelope history without any source-port calls or source-run lookup. A missing history file means no envelope; an invalid existing history file is an error, never a fallback to unrelated per-agent state. The report and visualizer render source provenance without requiring an agent transcript. Imported issue numbers participate in delivery's normal issue links.

All files are planned before writing. Two sources that would create the same absolute document path stop the import before any write, naming both sources and the path. Present files are not writes and do not collide. The whole-source document follows the same rule. Labelled unattributed material from text sources combines in source order in the unattributed document; an existing copy, including one brought by an imported run, remains unchanged and other material is recorded without writing it.

Text files are written before run seeding. At the first failed write, stop writing, remove previously created paths in reverse order, and remove the failed path if it now exists. Attempt remaining removals even after a removal failure. The seed owns rollback of its copied files: it computes a manifest excluding existing destinations, copies exactly those files, then commits carried rows, ownership and the source link in one transaction. A failed copy or transaction removes manifest files and newly created empty directories. The import removes only its own text writes after a failed seed. Stop messages report the cause, number removed and every path that could not be removed. Earlier files are never candidates for cleanup.

## Context

A delivering run previously started its first working Activity with no upstream envelope even when its request named an issue containing the already agreed work. The import supplies the work through the envelope channel selected by [Envelope succession](envelope-succession.md), without requiring every consuming prompt to rediscover the source.

A registry Activity would require agent configuration for deterministic work that has no agent. A Lifecycle placement rule does not offer one way to name issues, documents and runs across all run commands. Engine insertion depends on the explicit option, not on a configured Activity.

Synthesising separate Activity envelopes was rejected because markdown cannot establish the facts, decisions and assumptions those contracts require. Repairing each consumer's prompt was rejected because new consumers would have to remember the same rule. Only the filing prompt changes; import notes and comment dividers carry the consumption instructions.

Choosing the intended reference using language heuristics was rejected because ambiguity would be silent. Divider-only attribution avoids guessing from headings or filenames; fence awareness prevents quoted examples from splitting real documents. The closing marker prevents filer-authored text from becoming part of the last document.

Temporary-name writes and renames were rejected because they still require cleanup and introduce extra names into the directory Activity Runs snapshot. Leaving partial writes was rejected because the next import would treat an incomplete file as existing work and never finish it. Undo can remove only paths created by this invocation because planning never schedules existing paths.

Scanning the request was rejected because it gives earlier work two entry paths and cannot name an earlier run's handoffs and history. The request says what to do; the import identifies material to do it with. A separate prompt-file detector was also rejected: `--file` reads request text and `--import` imports a document, so a positional filename cannot silently choose between them. Chain-Activity exclusion still prevents a posted plan section from being attributed to the plan the chain will produce itself.

## Consequences

Colliding imports, unreadable or protected sources, cross-repository issues, pull requests and non-conversation sources with no usable document or carried Activity stop the run before an agent starts. A conversation-only import succeeds without creating handoff files.

Two risks remain accepted and unsolved: inherited conversation instructions can conflict with the Activity's role, and the whole conversation after pi's compaction becomes paid starting context on every turn. In pi 1.4.0 RPC checks, forked history and appended prompts were preserved; marker-following and JSON-only role-following each held in two of two samples on `anthropic/claude-haiku-5-5` at thinking `max`, but were inconsistent on other configurations. These small samples establish that the mechanism works, not that appending a role guarantees precedence. This import does not trim or filter the conversation. Reconsider the fork and prompt-precedence assumptions when a pi release changes `--fork` behavior or a live Activity fails to follow its role.

If the first Activity's model changes on resume, the existing model rule gives it a new session id and it branches again from the source. That requires the source file still to exist. The import record keeps the id reserved at import, not the replacement id. Incidental references in request text do not trigger importing.

The handoff files and saved envelope pin what a resumed run implements even if the source changes later. No later reconciliation or automatic refetch occurs. A failed cleanup is the exception to all-or-nothing writes: the operator must remove the paths named in the stop message before retrying. GitHub associations restrict which comments become instructions but do not establish that trusted content is correct.

Automated tests can establish parsing, byte preservation, provenance, stop conditions, rollback and replay. They do not establish that an agent follows the filing marker instruction or judges imported criteria and comment answers correctly. Those assumptions require a live filing run followed by a delivering run; a missing marker or a review ignoring an imported criterion is evidence to reconsider the prompt contract.
