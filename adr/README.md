# Architecture Decision Records (ADRs)

This tree records decisions about pi-crust. Portable engineering conventions live in [.claude/skills/adr/](../.claude/skills/adr/README.md); use that tree's [format and naming guide](../.claude/skills/adr/README.md#adr-formats--conventions) and the [authoring skill](../.claude/skills/adr-authoring/SKILL.md) when writing a record.

## Find a decision

- [Runtime layout](runtime-layout/define-each-command-as-one-definition-and-run-it-in-process.md): command dispatch, module placement and execution modes.
- [Activity handoff](activity-handoff/envelope-succession.md): which context passes to the next Activity.
- [Verification](deterministic-verification/run-repository-tasks-at-moments.md): when repository tasks run and where failures return.
- [Going back](going-back/charge-every-execution-to-one-attempt-budget.md): the ways a run executes earlier work again, and what each spends and records.
- [Model selection](choosing-models/choosing-the-right-model-for-an-activity.md): assigning a model and thinking level to work.

The task-based index in [AGENTS.md](../AGENTS.md#read-before-you-write) routes to individual records. Start a new project decision from [template.md](template.md), preserving the evidence, alternatives and constraints that explain it.
