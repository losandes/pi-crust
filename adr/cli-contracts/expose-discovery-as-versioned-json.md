---
Context: CLI discovery contracts
---

# Expose discovery as versioned JSON

## Status

accepted

Accepted interface for S4, recorded in S0 so CLI implementation and skill authoring can proceed independently. Neither `crust doctor` nor `crust list --json` is implemented by this record. The examples illustrate the contract; they are not captured command output or a fixed shipped catalogue.

## Decision

Provide `crust doctor [--json] [--config <path>] [--db <path>]` and add `--json` to `crust list [--config <path>]`. Both are command definitions in the existing single registry, usable inside or outside a Git repository. They inspect local installation and configuration without starting an agent, contacting a provider, installing anything or changing files.

### Shared serialization rules

JSON mode writes one UTF-8 JSON object followed by a newline to stdout, with no ANSI escapes, tables, banners or progress text. Diagnostics that cannot be represented in the response go to stderr. All object fields described below are required unless explicitly called optional. Arrays are present even when empty; booleans use `true` or `false`. Omit unavailable optional fields instead of serializing `null` or using an empty string as a missing path. Paths are absolute and resolved using the CLI's existing environment, working-directory and configuration precedence rules. Do not serialize secrets, configuration bodies or arbitrary environment values.

Every success or partial doctor response has integer `schema_version: 1`. This identifies the response shape, not the CLI release. Consumers ignore unknown fields, validate the required fields and refuse unsupported schema versions rather than parsing human output. Compatible additions retain the schema version; renamed or removed fields, changed meanings or new enum alternatives require a new schema version. The skill package separately declares the supported CLI SemVer range and discovery schema version in [its compatibility metadata](../skill-design/keep-the-skill-portable-and-teach-the-cli.md#package-contents-and-optional-host-adapters).

### Doctor response

Use `doctor` for startup diagnostics, not as a guarantee that a future run will succeed. It reports the currently executing CLI version and selected locations, distinguishing missing setup from unreadable or invalid setup. Merely invoking the command establishes that an executable was found; it cannot diagnose an executable missing from PATH. The host must perform command lookup first. A source-linked CLI also counts as an available executable; do not add an always-true `installed` field.

The object contains:

- **`cli`**: `version`, the nonempty version string of the executing CLI package. Do not infer it from another global install, a repository's root development manifest or the addon version.
- **`repository`**: `detected`, whether a Git root was found; `initialized`, whether that repository's selected configuration exists as a readable regular file; and optional `root`, the Git root, present exactly when detected. `initialized` is false outside Git. Parsing validity is reported separately, so a present but invalid repository configuration can still be initialized.
- **`machine`**: `config_dir`, the selected machine configuration directory, and `present`, whether that directory exists. An existing empty directory or one containing only inert examples counts as present, not as enabled configuration. A missing directory is false, not an inspection error; a non-directory at that location or a permission failure is an error.
- **`config`**: `valid`, whether the effective package, machine and selected repository layers loaded and validated; optional `path`, the selected repository configuration path, even when that file is absent; and `errors` and `warnings`, arrays of sanitized diagnostic strings. The config path is omitted when no repository layer is selected. Missing setup alone is not invalid configuration: package defaults remain usable. Malformed TOML, invalid merged settings and unreadable selected inputs make `valid` false. A file that is present but unreadable makes `repository.initialized` false and produces an error rather than appearing missing without explanation.
- **`trace`**: optional `db_path`, the selected trace database location. Include it when configuration and location resolution succeed, whether or not the file exists. Omit it when location resolution cannot be completed safely. The `trace` object itself is always present.

When an inspection fails, preserve the fields already knowable, set `config.valid` false and put actionable failures in `config.errors`. `config.errors` is empty when valid; warnings alone do not invalidate configuration. An invalid effective configuration omits `trace.db_path` rather than inventing a fallback location. Sanitization must not echo credentials embedded in a source document.

A healthy initialized example:

```json
{
  "schema_version": 1,
  "cli": { "version": "1.0.0" },
  "repository": {
    "detected": true,
    "initialized": true,
    "root": "/work/example"
  },
  "machine": {
    "config_dir": "/home/developer/.pi-crust/config",
    "present": true
  },
  "config": {
    "valid": true,
    "path": "/work/example/pi-crust.toml",
    "errors": [],
    "warnings": []
  },
  "trace": { "db_path": "/home/developer/.pi-crust/data/crust.db" }
}
```

Exit `0` means inspection succeeded, including a missing machine directory, an uninitialized repository or being outside Git. Exit `1` means an inspection or effective-configuration failure; JSON mode still returns the doctor object with diagnostics whenever inspection can produce a report. Exit `2` means invalid command usage, reported on stderr without a JSON result. The skill inspects the booleans to recommend setup; it must not treat exit `0` as evidence that repository setup exists.

Doctor uses the existing config resolver: explicit `--config` wins, then `CRUST_CONFIG` where a repository layer is eligible, then the repository default. Outside Git no implicit repository file is selected; an explicit `--config` can select one. `--db` wins over `CRUST_DB`, followed by the database location derived from effective data-directory settings, including `CRUST_DATA_DIR`. Resolve paths without opening, creating, migrating, connecting to or querying any database. Do not test credentials or network access as part of doctor.

### Catalogue response

`crust list --json` returns the same merged catalogue that the human listing describes, expanded into structured descriptions and Stage data rather than rendered strings. Do not parse the text renderer. Preserve effective declaration order in every entry array and the execution order of Stages and their Activities. Names are unique within each category, not across categories.

The object contains `schema_version`, `lifecycles`, `planners`, `activities` and `terminal`:

- **`lifecycles`** is an array of objects with `name`, `description` and `stages`. Each Stage has `name`, `strategy` (exactly `serial` or `concurrent`) and `activities` (an ordered array of resolved Activity-name strings). Include any terminal Activity at its configured position; do not flatten Stages and lose concurrency or invent a separate chain string.
- **`planners`** is an array of objects with `name` and `description`. These describe available planner commands, not their model configuration or a predicted chain.
- **`activities`** is an array of objects with `name`, `description` and `hidden`. `hidden` is a boolean. Include hidden Activities because they remain addressable, but let a completion UI decide whether to offer them by default. Do not append a presentation suffix to their descriptions.
- **`terminal`** is an array of objects with `name` and `description`, keeping terminal Activities separate from ordinary Activities. A consumer must not offer these as freely runnable ordinary Activities.

All names and descriptions are strings. An intentionally empty description is the empty string, not an omitted value. Map the configuration's `purpose` and the existing planner summaries into `description`; do not expose presentation-only `detail` strings. Validate merged configuration and resolved Lifecycle references before emitting a success response. Resolve aliases using the same normalization as execution, retaining engine-recognized special entries such as imports where applicable.

A deliberately small illustrative catalogue:

```json
{
  "schema_version": 1,
  "lifecycles": [
    {
      "name": "review-change",
      "description": "Inspect and review an existing change.",
      "stages": [
        { "name": "inspect", "strategy": "serial", "activities": ["scout"] },
        {
          "name": "review",
          "strategy": "concurrent",
          "activities": ["code-review", "outcome-review"]
        },
        { "name": "deliver", "strategy": "serial", "activities": ["gh-pull-request"] }
      ]
    }
  ],
  "planners": [
    { "name": "triage", "description": "Recommend a chain without running it." }
  ],
  "activities": [
    { "name": "scout", "description": "Find the relevant code.", "hidden": false },
    { "name": "code-review", "description": "Review the change's conventions.", "hidden": false },
    { "name": "outcome-review", "description": "Review the requested outcome.", "hidden": true }
  ],
  "terminal": [
    { "name": "gh-pull-request", "description": "Open or update the pull request." }
  ]
}
```

Exit `0` means a complete validated catalogue was emitted. Exit `1` means inspection, loading or validation failed; emit a diagnostic on stderr and no JSON success object, rather than an empty catalogue that looks valid. Exit `2` means invalid command usage with the same stderr-only behavior. Without `--json`, retain the human-readable listing. Both formats share loading and validation; the JSON flag only changes serialization.

## Context

The current `list` command calls the catalogue loader and text renderer together. Its `TCatalogue` entries carry only `name` and presentation `detail`; the renderer adds ANSI formatting. This is insufficient to preserve a Lifecycle's serial and concurrent Stages or a hidden Activity's structured state for a skill or completion adapter.

The configuration model already provides ordered Stages, explicit strategies and Activity visibility. A JSON projection should expose those values without leaking model assignments, full configuration or host-dependent rendering. Startup diagnostics likewise belong in the CLI because every host needs the same resolution behavior; a shell-only addon preflight would duplicate platform and configuration rules.

A static lifecycle list in the skills package was rejected because repositories can change their catalogue. Parsing help tables was rejected for data exchange because formatting is not an API. A top-level schema version allows consumer changes to be coordinated without requiring skill and CLI release numbers to match.

## Consequences

S4 implements and tests these shapes. S5 may author skill behavior against them before the commands exist, but end-to-end acceptance waits for S4 and the S11 switchover. Tests must cover missing setup, outside-Git use, explicit overrides, malformed and unreadable configuration, empty categories, hidden Activities, terminal placement, concurrent Stages, warning separation and database-free discovery. No paid or network operation is needed to verify these contracts.

The doctor is deliberately narrower than a provider health check. Its successful result establishes local inspection, not authentication, model availability or eventual run success. The catalogue describes configured entries, not authorization to execute or publish anything. If later discovery needs new facts, prefer compatible fields over changing the meaning of the accepted ones.
