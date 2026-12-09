---
Context: Skill design
---

# Keep the skill portable and teach the CLI

## Status

accepted

Accepted target for the restructure. S0 records the interface and boundaries; later stages author, evaluate and publish the package. No adapter or skill migration is implemented by this record. S5 authored the package, and S11 removed the root skill it replaces. S10 replaced the `/crust` prompt template with a Pi extension that completes from the live catalogue.

## Decision

### Portable core and invocation

**D1 — Keep one skill with lazy-loaded cookbooks.** Publish `@polyn/pi-crust-skills` from `packages/skills/`, independently of the CLI. Its portable core is `skills/pi-crust/SKILL.md`, with matching directory and skill names, concise routing metadata and relative links to supporting files. The router owns startup, safety and command-display rules. Cookbooks loaded by user intent cover getting started, choosing a Lifecycle, launching, watching, steering or recovering, and configuring pi-crust. Load detailed references only when needed.

**D6 — Make harness compatibility a core constraint.** Use the [Agent Skills format](https://agentskills.io/specification) for the portable core, with standard frontmatter and no required Pi-specific metadata or invocation syntax. Instructions request capabilities such as running a command or reading a file, not harness-specific tool names. Resolve bundled references relative to the installed skill, never a developer's clone or a fixed installation path. A harness with skill loading, file reading and command execution must be able to use every core capability without an extension.

Use `pi-crust` as the single skill name. In Pi the explicit skill form is `/skill:pi-crust <request>`; other hosts use their native invocation. Natural-language selection remains supported through the description. The Pi convenience entry point is `/crust <request>`, using CLI verbs when supplied and accepting free-text intent when they are not. For example, `/crust ship add rate limiting` selects the same operation as `crust ship "add rate limiting"`, while a request to discuss the change must not launch it.

Do not create a skill per Lifecycle or Activity, whether generic (`ship`) or prefixed (`pi-crust-ship`). A static skill inventory cannot represent each repository's configured catalogue, and it requires newcomers to choose the Lifecycle before asking for help. Read the live catalogue instead of maintaining a roster in the skill.

### CLI ownership and teaching behavior

**D2 — Keep command syntax authoritative in the CLI.** The skill teaches intent, Lifecycle selection, prompt preparation, configuration and recovery. `crust help` and `crust help <command>` own flags and syntax. Read Lifecycles, planners, Activities and terminal Activities from the merged catalogue; do not substitute package defaults for a repository's configured entries.

**D7 — Put deterministic behavior in the CLI.** Use the [versioned discovery commands](../cli-contracts/expose-discovery-as-versioned-json.md), not addon-owned configuration parsers, database queries or shell preflight scripts. Detect a missing executable through the host's command lookup; the doctor cannot report when its own executable is absent. Read `crust --version` and check it against the skills package's declared supported range before calling `crust doctor --json` or `crust list --json`, so an older CLI without discovery support gets a compatibility explanation rather than an unknown-command failure. On a mismatch, explain the compatible installation choices rather than guessing unsupported commands or installing a second CLI automatically.

The skill must expose all public CLI capabilities, including individual Activities, arbitrary supported chains, configuration, verification, run communication and recovery, observation and housekeeping. Prefer command help over copying every flag into Markdown. Use `crust report-json`, `crust activity-runs`, `crust tail` and other public commands for observation rather than querying SQLite directly.

Show every CLI operation in a copyable shell block before executing it, with one sentence explaining its purpose. Display the actual command and shell-safe argument boundaries. When automation requires backgrounding, output capture or a JSON form, also show the simpler terminal equivalent and label the distinction; do not present a command that was not executed as the one that ran. Never display credentials. Report the result, relevant run identifier and command for continuing; after a multi-step operation, collect the useful commands into a repeatable sequence without another tutorial. Explain a short form's general equivalent when it teaches how to adapt the operation, such as `crust ship` versus `crust run --lifecycle ship`.

Preserve user and harness authorization boundaries. Showing a command is not approval to execute it. A request to explore or discuss does not authorize a run, installation, configuration edit, publication or deletion. The skill orchestrates pi-crust; it does not implement, plan or test in an Activity's place. Drafting and reviewing the launch prompt is distinct from doing an Activity's work.

**D9 — Hand interactive commands to a real terminal.** When the host cannot provide the required terminal interaction, print the command and let the developer run it. Do not assume a harness-specific shell escape, terminal API or background-process facility. For unattended setup, explain and obtain authorization for defaults before using `crust init --yes`; never silently substitute it for an interactive choice. Apply the same handoff rule to `crust please` and `crust join` when a terminal is unavailable.

### Package contents and optional host adapters

**D3 — Separate user guidance from contributor internals.** User cookbooks and their supporting references belong with the portable skill. Runtime-extension contributor guidance belongs in repository documentation. The canonical configuration reference remains owned and shipped by the CLI at `packages/crust/docs/config.md`; the skill must not maintain a handwritten copy.

**D4 — Declare CLI compatibility explicitly.** Store the supported CLI SemVer range in `packages/skills/package.json` as `crustCompatibility`, for example `{"cli": ">=1.0.0 <2.0.0", "discoverySchema": 1}`. This is an illustrative range, not the initial release range. Use this single declaration for startup guidance, checks and distribution metadata. Do not install `@polyn/pi-crust` as a runtime dependency of the addon, because its nested executable could differ from the developer's chosen `crust` on PATH. **D14 — Version the CLI and skill independently.** The [publication decision](../runtime-layout/publish-the-built-package-on-release.md) governs independent versioning; changing engine code alone must not require a skills release.

**D8 — Restrict adapters to host conveniences.** The Pi `/crust` extension lives under `adapters/pi/`; the Claude Code adapter's documentation lives under `adapters/claude-code/`. The Pi package manifest points explicitly to the portable skill and its selected adapter resources. The Claude Code marketplace lives at the repository root in `.claude-plugin/marketplace.json`, is named `polyn`, and offers the plugin `pi-crust`. That entry is the plugin's only manifest and names `packages/skills/` as the plugin's root, so Claude Code discovers the portable skill in place at `skills/pi-crust/` and the repository holds no copy of it. The plugin has no `.claude-plugin/plugin.json` and declares no `version`, so an installed copy is versioned by commit. Claude Code invokes the skill by its native plugin-skill name, `/pi-crust:pi-crust`. If a host needs copied resources, produce them from the canonical skill at packaging time rather than maintaining a second authored skill.

A Pi-only extension provides `/crust`, replacing the prompt template that first provided it. It completes `crust` command names carried by the adapter, checked against the command registry by a repository test because the catalogue response holds no commands, and Lifecycle and Activity names from `crust list --json`. It starts no other `crust` command. Only one provider of `/crust` is ever loaded. Completion failure leaves a usable free-text route. Routing sends one user message holding the skill block Pi's own `/skill:pi-crust` expansion produces, followed by the request unchanged, because Pi's expansion trims the request. S10 verified in Pi 1.4.0 that the two skill blocks are identical. Adapter-specific command spellings and install instructions belong in that adapter's documentation, not the core instructions. Other skill-capable hosts must retain a documented direct-directory installation path without a Pi extension or Claude Code plugin.

Distinguish the developer session's host adapter from the in-run coding-agent integration and path-policy extension. Making this skill portable does not implement another coding agent inside pi-crust runs, and installing an addon must not alter the runtime's host-extension loading policy.

### Verification contract

**D5 — Evaluate behavior, not only frontmatter.** Keep permanent scenarios under `packages/skills/evals/`. Assert the commands that must execute, the commands that must be shown, the outcome and actions that must not occur. Include setup, explicit Lifecycle selection, free-text routing, discussion without launching, missing or incompatible CLI, interactive handoff, watching and recovery, and repository-defined catalogue entries.

**D10 — Exercise each supported host.** Reuse the scenarios with Pi and Claude Code runners. Paid model evaluations are explicitly invoked, not a silent gate expense. Validate skill discovery and actual host behavior rather than claiming compatibility from shared file syntax. Demonstrate a deliberately broken skill failing a scenario before relying on a clean evaluation result.

**D13 — Check the skill and CLI together.** Add a deterministic contract check against the command registry and argument definitions used to generate help. Check runnable examples for command and flag validity, distinguishing signatures and placeholders from literal arguments. Demonstrate detection of an unknown flag. Keep the check in this repository so a CLI change and corresponding skill guidance can change in one pull request. Syntax checks complement, but do not replace, scenario evaluations.

## Context

The former root `SKILL.md` routed to cookbooks but assumed the skill directory was also the runtime package. Its package command table invoked contributor scripts by path, and its observation guidance permitted direct database reads. Moving it unchanged would have preserved those installation assumptions and taught developers operations other than the public CLI.

The desired adoption path is assistance that also teaches independent CLI use. A single intent-oriented skill avoids making developers learn the lifecycle taxonomy first. A `/crust` convenience command resembles the terminal interface without making that Pi-specific spelling a portability requirement.

An extension is useful for completion but adds executable host integration and maintenance. A prompt template provided the initial Pi shortcut without that code; S10 replaced it with the extension. A separate skill per operation was rejected because names, descriptions and shared rules would multiply while configured Lifecycles still vary by repository. Copying the full CLI reference into Markdown was rejected because it creates a second syntax authority.

Claude Code refuses a plugin component that resolves outside the plugin's own directory, whether the path is written with `..` or reached through a symbolic link, and an install from a hosted marketplace copies only the plugin's directory. A plugin rooted at `adapters/claude-code/` therefore cannot serve the portable skill, which is why the plugin's root is the skills package directory. A generated copy of the skill under `adapters/claude-code/` was rejected because it adds a second tree and a drift check without changing what a user receives. A `.claude-plugin/plugin.json` was rejected because Claude Code's strict validation requires a manifest to declare a `version`, and a declared version holds installed users on their cached copy until the string changes.

## Consequences

The CLI and skills remain independently installable with `npm install -g @polyn/pi-crust` and `pi install npm:@polyn/pi-crust-skills` for the Pi adapter. Host-neutral installation uses the portable skill directory and its bundled resources; exact host installation paths and plugin commands must be verified before being documented as working.

A shared repository enables contract checks without coupling release numbers. The core may have less host-specific polish than an extension; adapters may improve discovery and completion but cannot become prerequisites for operations. Claude Code plugin invocation and each host's installation mechanics remain implementation checks, not capabilities established by S0. S10 verified Pi extension routing in Pi 1.4.0.

The library's coverage is broader than launching `ship`: cookbook routing and evaluations must also account for commands that require confirmation, terminal access or cleanup. Reconsider an adapter when it duplicates CLI logic or introduces behavior that cannot be reached through the portable core.
