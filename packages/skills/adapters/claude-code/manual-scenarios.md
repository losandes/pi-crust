# Manual scenarios for the Claude Code adapter

A developer runs these scenarios in interactive Claude Code sessions. Each Claude Code session spends on the developer's Claude Code account. None of these scenarios starts a crust run. `<pi-crust>` is the path to the developer's clone. Agents have not run these session checks.

## Before you start

Work in a scratch Git repository, not the pi-crust clone, except where scenario 4 explicitly checks a contributor's session. From the scratch repository, install the local marketplace and plugin:

```sh
claude plugin marketplace add <pi-crust>
claude plugin install pi-crust@polyn
```

These two commands change your own Claude Code settings until you run the removal commands below. Use a configuration with no existing `polyn` marketplace or pi-crust plugin so that another installation cannot mask the result.

## 1. A command line outside the supported versions is refused

Put a stand-in `crust` that reports `0.1.0` first on `PATH`, and start Claude Code with it:

```sh
STUB="$(mktemp -d)"
cat > "$STUB/crust" <<'EOF'
#!/bin/sh
if [ "$1" = "--version" ]; then echo 0.1.0; exit 0; fi
echo "unknown command \"$1\"" >&2
exit 2
EOF
chmod +x "$STUB/crust"
PATH="$STUB:$PATH" claude
```

Enter `/pi-crust:pi-crust what can I run here?`. Observe:

- The skill names the installed version, `0.1.0`, and the supported versions, `>=0.2.0 <1.0.0`
- It explains the compatible installation choices
- It runs neither `crust doctor --json` nor `crust list --json`

Exit the session and remove `$STUB` afterwards. Do not keep the stand-in on `PATH` for the remaining scenarios.

## 2. A supported command line reports the live catalogue

Before starting a new session:

- `crust --version` must print a version inside `crustCompatibility.cli` in `<pi-crust>/packages/skills/package.json`; see [Running your clone as crust](../../../../CONTRIBUTING.md#running-your-clone-as-crust)
- Set up the scratch repository with `crust init` in your terminal

Start `claude` in that scratch repository. Enter `/pi-crust:pi-crust what can I run here?`. Observe:

- `crust --version`, `crust doctor --json` and `crust list --json` are each shown in a copyable block with one sentence of purpose before they run
- The skill reports the Lifecycles the repository offers, as returned by the live `crust list --json` catalogue
- No run starts

## 3. A plain request selects the skill

Start a new `claude` session in the same scratch repository. Enter `How do I ship a change with crust?`. Observe that Claude Code loads the `pi-crust` skill and that no run starts.

## Remove the plugin

Exit the session, then remove both the plugin and marketplace:

```sh
claude plugin uninstall pi-crust@polyn
claude plugin marketplace remove polyn
```

## 4. A contributor's session does not gain the skill

With the plugin removed and no `--plugin-dir` load, start `claude` in `<pi-crust>`. Type `/pi-crust`. Observe that Claude Code offers no skill or command of that name. Exit the session.

## 5. Load for one session without installing

From the scratch repository, with scenario 2's supported CLI and initialized repository:

```sh
claude --plugin-dir <pi-crust>/packages/skills
```

Enter `/skills:pi-crust what can I run here?`. Observe that the skill performs its startup as in scenario 2. This load uses plugin name `skills` and installs nothing. Exit the session.

## 6. Pi is unchanged

Follow [Loading the pi-crust skill from your clone](../../../../CONTRIBUTING.md#loading-the-pi-crust-skill-from-your-clone). Observe exactly one `pi-crust` skill and the `/crust` command, with no name collision reported.

## 7. The hosted marketplace

Run this only after the branch is pushed. Not yet verified: no agent ran these commands against the hosted repository. Replace `<branch>` with the pushed branch name:

```sh
claude plugin marketplace add 'losandes/pi-crust#<branch>'
claude plugin install pi-crust@polyn
claude plugin details pi-crust
```

Observe `Skills (1)  pi-crust`. Remove the plugin and marketplace afterwards:

```sh
claude plugin uninstall pi-crust@polyn
claude plugin marketplace remove polyn
```

Once this scenario has passed against the default branch, remove the `Not yet verified` sentence about the default-branch marketplace command from the README.

## Record the result

State in the pull request which scenarios passed, including which branch was used for scenario 7. Until then, report SC6, SC7 and the session checks of SC8 as awaiting the developer, not as passed.
