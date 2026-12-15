#!/usr/bin/env bash
# Checks a packed skills archive before it is published.
#
# 1. The archive holds exactly the files in packages/skills/packed-files.txt.
#    Adding a file to the package means adding it to that list.
# 2. A Pi with an empty profile, given the unpacked archive, loads exactly the
#    pi-crust skill and the /crust command, both from the archive. Pi does not
#    warn when a skill is missing or shadowed, so the listing itself is the check.
#
# Calls no model and needs no sign-in. Everything happens in a scratch directory
# that is removed on exit; the real HOME and Pi profile are not touched.
#
# Usage:
#   packages/skills/build/check-archive.sh <archive.tgz> <pi executable>
#
# Exit codes: 0 = clean, 1 = check failed, 2 = usage error

# Stop on the first failing command, on an unset variable, and on a failure
# anywhere in a pipeline, not only in its last command.
set -euo pipefail

# --- Arguments ----------------------------------------------------------------

if [ "$#" -ne 2 ] || [ ! -r "$1" ] || [ ! -x "$2" ]; then
  echo "usage: $0 <archive.tgz> <pi executable>" >&2
  exit 2
fi
# Make both paths absolute: the script changes directory below, and a relative
# path would then point somewhere else.
ARCHIVE="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
PI="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
# The committed list lives in packages/skills/, one directory above this script,
# so the script finds it wherever it is run from.
EXPECTED_FILES="$(cd "$(dirname "$0")/.." && pwd)/packed-files.txt"

# Everything this script creates goes in one scratch directory, which is removed
# however the script exits: success, a failed check or an error.
SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT

# Prints one failure message and stops with exit code 1.
fail() {
  echo "check-archive: $1" >&2
  exit 1
}

# --- Check 1: the archive holds exactly the expected files ---------------------

# List the archive's contents as paths relative to the package root, sorted the
# same way as packed-files.txt. npm puts every file under a top-level package/
# directory, which is removed. Entries ending in / are directories, not files;
# npm's own archives have none, but a hand-repacked one does.
tar -tzf "$ARCHIVE" | grep -v '/$' | sed 's|^package/||' | LC_ALL=C sort > "$SCRATCH/packed-files.txt"
# Any difference fails the check, and the diff names each extra or missing file.
diff -u "$EXPECTED_FILES" "$SCRATCH/packed-files.txt" >&2 \
  || fail "the archive's files differ from packages/skills/packed-files.txt (- expected, + packed)"

# --- Check 2: Pi loads exactly the skill and /crust from the archive -----------

# Unpack the archive into scratch/package. Pi will load it from there, so the
# check covers what would be published, not the files in this repository.
mkdir -p "$SCRATCH/home" "$SCRATCH/cwd"
tar -xzf "$ARCHIVE" -C "$SCRATCH"
# pwd -P resolves symbolic links. On macOS the temporary directory is reached
# through one (/var is a link to /private/var), and Pi reports resolved paths,
# so the expected paths below must be resolved too.
PACKAGE="$(cd "$SCRATCH/package" && pwd -P)"
# Run Pi from an empty directory so it finds no project skills, settings or
# context files that could add commands or shadow the packaged skill.
cd "$SCRATCH/cwd"

# Runs a command with a Pi profile that exists only in scratch: an empty home
# and Pi configuration directory, so no skill or package the developer has
# installed is loaded and nothing is written to the real profile. It also drops
# inherited Pi variables that would point Pi at another installation, package
# directory or session store.
pi_in_scratch() {
  env -u PI_PATH -u PI_PACKAGE_DIR -u PI_CODING_AGENT_SESSION_DIR \
    HOME="$SCRATCH/home" PI_CODING_AGENT_DIR="$SCRATCH/home/.pi/agent" "$@"
}

# Print which Pi ran the check, so a failure can be matched to a Pi version.
echo "pi $(pi_in_scratch "$PI" --version)"

# Install the unpacked archive as a Pi package. A local path is used in place,
# and PI_OFFLINE stops Pi from reaching the network while doing it.
pi_in_scratch env PI_OFFLINE=1 "$PI" install "$PACKAGE" > /dev/null \
  || fail "pi install failed"
# Ask Pi which commands it loaded, without calling a model. In RPC mode Pi reads
# one JSON request per line from stdin and writes one JSON response per line to
# stdout; get_commands lists every command and skill with the file it came from.
# The flags keep the run self-contained: no session file, no network, no project
# trust, no MCP servers and no AGENTS.md or CLAUDE.md. timeout stops a Pi that
# never answers after 60 seconds instead of holding a release runner for hours.
# A non-zero exit means Pi failed to start, such as an extension that would not
# load; stderr says why.
echo '{"id":"1","type":"get_commands"}' \
  | pi_in_scratch timeout 60 "$PI" --mode rpc --no-session --offline --no-approve --no-mcp --no-context-files \
    > listing.jsonl 2> stderr.txt \
  || fail "pi exited $? listing commands: $(cat stderr.txt)"
# Pi can also exit 0 and still print a warning while loading. Any output on
# stderr fails the check.
[ -s stderr.txt ] && fail "pi reported while loading the archive: $(cat stderr.txt)"

# Reduce the listing to one "<command> <source file>" line per command, leaving
# out Pi's built-in commands, which ship with Pi itself and not with any package.
LOADED="$(jq -r 'select(.command == "get_commands") | .data.commands[] | select(.sourceInfo.source != "builtin") | "\(.name) \(.sourceInfo.path)"' listing.jsonl | LC_ALL=C sort)"
# Exactly these two must remain, both loaded from the unpacked archive. This
# catches a missing skill, a missing /crust, a second copy of either, a copy
# loaded from somewhere else, and any unexpected extra command.
EXPECTED="$(printf '%s\n' "crust $PACKAGE/adapters/pi/extensions/crust/index.ts" "skill:pi-crust $PACKAGE/skills/pi-crust/SKILL.md")"
[ "$LOADED" = "$EXPECTED" ] \
  || fail "$(printf 'pi did not load exactly the skill and /crust from the archive\nexpected:\n%s\nloaded:\n%s' "$EXPECTED" "$LOADED")"

# Both checks passed.
echo "check-archive: $(wc -l < "$EXPECTED_FILES" | tr -d ' ') expected files; Pi loaded pi-crust and /crust from the archive"
