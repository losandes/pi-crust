# Architecture Decision Records (ADRs)

This tree records decisions about pi-crust. Portable engineering conventions live in [.claude/skills/adr/](../.claude/skills/adr/README.md); use that tree's [format and naming guide](../.claude/skills/adr/README.md#adr-formats--conventions) and the [authoring skill](../.claude/skills/adr-authoring/SKILL.md) when writing a record.

## Find a decision

- [Workspace layout](workspace-layout/organize-products-as-workspace-packages.md): product packages, shared code, deployment boundaries and the retained command execution contract.
- [Skill design](skill-design/keep-the-skill-portable-and-teach-the-cli.md): portable orchestration, CLI teaching and optional developer-session host adapters.
- [CLI discovery](cli-contracts/expose-discovery-as-versioned-json.md): the doctor and catalogue JSON interfaces shared by the CLI, skill and completion adapters.
- [Publication](runtime-layout/publish-the-built-package-on-release.md): checked CLI and skills archives and independent product releases.
- [Activity handoff](activity-handoff/envelope-succession.md): which context passes to the next Activity.
- [Verification](deterministic-verification/run-repository-tasks-at-moments.md): when repository tasks run and where failures return.
- [Going back](going-back/charge-every-execution-to-one-attempt-budget.md): the ways a run executes earlier work again, and what each spends and records.
- [Model selection](choosing-models/choosing-the-right-model-for-an-activity.md): assigning a model and thinking level to work.

## Route restructure work

| When the task involves                                                                | Read first                                                                                             |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Moving source, extracting shared capabilities or adding a product or deployable       | [Organize products as workspace packages](workspace-layout/organize-products-as-workspace-packages.md) |
| Authoring the user skill, teaching CLI commands or adding a developer-session adapter | [Keep the skill portable and teach the CLI](skill-design/keep-the-skill-portable-and-teach-the-cli.md) |
| Implementing or consuming doctor, catalogue JSON or discovery compatibility           | [Expose discovery as versioned JSON](cli-contracts/expose-discovery-as-versioned-json.md)              |
| Building, versioning, packing or releasing either published product                   | [Publish the built package on release](runtime-layout/publish-the-built-package-on-release.md)         |

These accepted target records were added in S0; they do not assert that the source move, new CLI commands or addon publication have happened. The superseded runtime layout record preserves execution requirements explicitly retained by the workspace decision. The existing [AGENTS.md routing](../AGENTS.md#read-before-you-write) continues to identify current-tree conventions until the move updates it.

Start a new project decision from [template.md](template.md), preserving the evidence, alternatives and constraints that explain it.
