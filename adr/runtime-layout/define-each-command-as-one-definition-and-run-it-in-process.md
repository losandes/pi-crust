---
Context: Runtime layout
---

# Run command definitions in one process

## Status

superseded

Replaced by [Organize products as workspace packages](../workspace-layout/organize-products-as-workspace-packages.md). The replacement changes source placement, package-root discovery and contributor-link locations while explicitly retaining this record's unchanged execution contract by reference. The old paths below describe the pre-restructure layout, not the target. S0 records the target; later stages move the source.

Previously superseded [Define each command once and dispatch from CLI](define-each-command-once-and-dispatch-from-cli.md).

## Decision

Keep the runtime's top level limited to these entries:

| Entry           | Holds                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| `cli.ts`        | The `crust` command: reads the registry, resolves environment and Git root, and runs one handler in its own process |
| `commands/`     | Command definitions, argument handling, shared command-line behavior and their tests                                |
| `config/`       | The package's default configuration: `crust.config.toml`, `crust.activities.toml`, `crust.lifecycles.toml`          |
| `domains/`      | Capability-owned logic behind public domain indexes                                                                 |
| `lib/`          | Packages used across domains                                                                                        |
| `testing/`      | Shared test fixtures and terminal-capture helpers                                                                   |
| `prompts/`      | Shipped Activity prompts and tests of their content                                                                 |
| `extensions/`   | Adapters loaded into the pi host, currently the package path policy                                                 |
| `README.md`     | Runtime usage and layout documentation                                                                              |
| `tsconfig.json` | The runtime compiler project, excluding host-loaded extensions                                                      |

Each command is one default-exported definition in `runtime/commands/<name>/index.ts`, with its tests beside it. The `--version` definition uses the `version` folder. Its definition carries its argument spec, summary, examples, environment documentation, repository requirement, pinned Lifecycle when applicable, and handler. One pure parser interprets every command's argv. Shared arguments are declared once, and usage and help are generated from these same specs.

`runtime/commands/index.ts` is the sole registry and statically imports the definitions. The dispatcher imports the registry, changes directory to the Git root when one exists, parses through the selected definition and calls its handler in the same process. A command module has no import-time process inputs or effects and does not exit the process. The dispatcher reports uncaught handler failures and exits after flushing stdout and stderr. Adding a command means adding its definition and registering it, without another dispatch or help table.

Commands run from the Git repository's root. `help`, the bare listing, `--version`, `init`, `observe`, `config` and `list` also run outside a repository, where no repository configuration is read. Environment files are read from the nearest ancestor directory, including the starting directory, holding either `.env` or `.env.local`. Both files are read from that one directory; `.env.local` overrides `.env`, and the invoking environment overrides both.

A contributor's clone keeps `runtime/cli.ts` as its `bin` entry: bun executes the TypeScript source, and `bun link` puts that working copy on the contributor's PATH. An edit needs neither a build nor relinking.

An installed package is built by `scripts/build-package.ts`, with bun driving esbuild. Its `bin` names `runtime/cli.js`, and Node at the minimum version declared in `engines` executes JavaScript. All commands share one self-contained `runtime/cli.js` bundle beside the copied configuration, prompts and templates; the package also includes a self-contained JavaScript path-policy extension and the visualizer API server. There are no per-command or installer program files in the package. Its runtime dependencies are `zod` and `smol-toml`. The visualizer API server runs on Node. In a clone, `observe`'s development server still requires bun; an installed package [serves the prebuilt UI](publish-the-built-package-on-release.md).

The package finds its own files from the nearest ancestor of its executing module that holds `runtime/config/crust.config.toml`. `CRUST_HOME` preserves arguments and the starting directory while handing the invocation to that home's `runtime/cli.ts` under bun or `runtime/cli.js` under Node. A home without the matching file is refused rather than falling back; an override naming this package's real path runs it without recursion.

Under Node, environment files are read only by the ancestor-directory rule above. In a clone, bun additionally performs its implicit loading of `.env`, `.env.<NODE_ENV>` and `.env.local` from each process's working directory.

`crust` is the command people type, and every command pi-crust prints or documents is written `crust <command>`. Repository setup follows the [install cookbook](../../cookbooks/install.md).

Capability logic belongs in its domain and is exposed through that domain's index. Run recording, resumption, workflow arguments and printed continuation lines belong to the runs domain; no engine domain imports command-line code, including through its tests. Shared command-line argument handling lives under `commands/_args/`, file and process access under `commands/_data/`, and behavior under `commands/_use-cases/`. Code used by one command stays in that command's folder. Commands receive process inputs through ports, compose domain calls, print and return an exit code.

`prompts/` holds Markdown input to agents rather than an imported runtime API. `extensions/` runs inside pi's process and is checked against its host separately from the runtime project. `testing/` holds test-only fixtures rather than production capabilities or production packages.

| New artifact                 | Destination                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| Entry point of a new command | A definition in `runtime/commands/<name>/index.ts`                                                       |
| Function two commands need   | The owning capability domain, or the shared argument, data or use-case folders under `runtime/commands/` |
| Prompt                       | `runtime/prompts/<directory>/`, named by the entry's `prompts` setting                                   |
| Pi extension                 | `runtime/extensions/`, with explicit host-loading integration; configuration cannot add one              |
| Shared test helper           | `runtime/testing/`; a helper specific to one subject stays with that subject's tests                     |

The general package and layer rules remain those in [domains and Atomic Design](../../.claude/skills/adr/project-organization/1-domains-and-atomic-design.md) and the [backend domain design brief](../../.claude/skills/adr/project-organization/backend-domains-design-brief.md).

## Context

The previous entry point started `just`, and trace listings additionally required the `sqlite3` shell. Command names and help were maintained separately from execution wiring. Issue 204 requires a command that runs with bun and Git alone, including from an unstamped repository or outside Git for discovery and setup. [Issue 208](https://github.com/losandes/pi-crust/issues/208) extends installation to machines with Node, Git and pi but no bun, without changing the contributor's source workflow.

Shipping a bun binary was rejected because installation must not add a runtime beyond Node. A feasibility probe of `bun build --target node` produced broken entry-point guards for modules that also export `main`. Emitting with `tsc` would require rewriting extensionless imports throughout the source. Bundling with esbuild resolves those imports without changing the source paths. Only the dispatcher keeps an entry-point guard: a guard in an imported module also fires when that module is bundled into the entry, so the installer and observe launchers are imported without guards.

Both execution modes use a `node:sqlite` adapter, loaded with its SQLite experimental warning muted on Node 22 while other warnings still propagate. Writable connections checkpoint without waiting for locks and close before a temporary read-only keeper closes; that preserves WAL sidecars for Bun's read-only readers. A plain `DatabaseSync.close()` removes those files, making Node-written data unreadable by the unchanged Bun readers on macOS.

Passing a new root flag to every command was rejected because programs already resolve relative arguments and configuration from their working directory. The previous decision used separate processes at the Git root and rejected importing commands because their process inputs and exit handling were not a shared API. [Issue 266](https://github.com/losandes/pi-crust/issues/266) explicitly replaces that arrangement: definitions now share typed ports, typed parsed arguments and a numeric handler status. Changing directory in the dispatcher preserves the root contract without a second process. The registry remains the single inventory; dispatch, help and the bare listing all read it.

The bare listing uses help's command-list renderer rather than a separate listing program or special dispatch branch. Demo is a command rather than a step-list facility every definition carries. Trace listings share a factory and use read-only SQLite queries, with numeric values rendered as text to preserve shell output such as `0.0`.

The old dispatcher repeated required arguments for some commands. Definitions instead assign each positional once; consult and steering text contains only the words after the run id and Activity. Unknown flags and surplus positionals are refused consistently before the handler. A typed configuration path wins over defaults wherever that flag is declared.

Every background crust process starts the current package's `runtime/cli.ts` or `runtime/cli.js` followed by a command name. This includes demo, command-builder launches, attached and detached resumes, and the visualizer's run actions. `init`, `update` and `observe` call their imported launchers in process.

## Consequences

Repositories invoke the installed `crust` command directly. Existing setup artifacts are handled as described in the [migration reference](../../packages/crust/docs/config.md#configuration-that-is-no-longer-read). Publication and the prebuilt visualizer are decided in [Publish the built package on release](publish-the-built-package-on-release.md).

A run records `{ command, argv, cwd }`, with the typed command name and argument boundaries. Continuation output prints that command, and resume starts the current entry with the same command and arguments plus canonical run-id and resume flags. Runs from an earlier version, including program-path records or malformed records, are refused with an earlier-version explanation. Their invocation files are neither migrated nor deleted. Clone and package modes share the new record shape rather than mapping program paths. Environment-derived defaults are resolved again at resume; they are not injected into the recorded argv.

The package path policy remains the only extension loaded by a run. Prompts are read from the package, or from beside the machine or repository file that first declares an entry; configuration provides no extension override. New host adapters require an explicit loading decision.

A configuration nested below the Git root is no longer selected implicitly by starting beneath it: commands now consistently start at the Git root. `CRUST_CONFIG` or a command's explicit configuration option selects another file.
