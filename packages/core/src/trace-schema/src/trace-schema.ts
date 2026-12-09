import { RUN_DIRECTORIES_SCHEMA } from '../../run-directories'

export const SCHEMA = `
${RUN_DIRECTORIES_SCHEMA}
CREATE TABLE IF NOT EXISTS sessions (
  run_id        TEXT PRIMARY KEY,
  lifecycle      TEXT,                -- stage(s) or lifecycle(s) run, e.g. "plan + build"
  request       TEXT,
  status        TEXT,
  engineer      TEXT,
  started_at    TEXT, ended_at TEXT,
  total_tokens  INTEGER DEFAULT 0, total_cost REAL DEFAULT 0,
  archived      INTEGER DEFAULT 0,  -- review triage, set by the UI; never by a run
  workspace_root TEXT,              -- the working tree this run ran in
  branch        TEXT,               -- the branch it was on when it started
  repository_root TEXT,             -- primary working tree of the repository
  imported_from TEXT,
  name          TEXT                -- --name, verbatim; display clips, storage does not
);
CREATE TABLE IF NOT EXISTS activity_runs (
  activity_run_id      TEXT PRIMARY KEY,
  run_id        TEXT REFERENCES sessions,
  seq           INTEGER,
  name TEXT, kind TEXT, owner TEXT, description TEXT,
  status        TEXT DEFAULT 'fail',
  error         TEXT,
  started_at    TEXT, ended_at TEXT
);
CREATE TABLE IF NOT EXISTS events (
  event_id      TEXT PRIMARY KEY,
  run_id        TEXT REFERENCES sessions,
  activity_run_id      TEXT REFERENCES activity_runs,
  parent_id     TEXT,
  type          TEXT,
  name          TEXT,
  payload_json  TEXT,
  tokens        INTEGER,
  started_at    TEXT, ended_at TEXT
);
CREATE TABLE IF NOT EXISTS envelopes (
  envelope_id   TEXT PRIMARY KEY,
  run_id        TEXT REFERENCES sessions,
  activity_run_id      TEXT REFERENCES activity_runs,
  agent         TEXT,
  output_type   TEXT,
  payload_json  TEXT,
  valid         INTEGER,
  created_at    TEXT
);
CREATE TABLE IF NOT EXISTS gate_results (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id        TEXT REFERENCES sessions,
  activity_run_id      TEXT REFERENCES activity_runs,
  gate          TEXT,
  passed        INTEGER,
  violations_json TEXT,
  checks_json   TEXT,               -- [{item, ok, note}] — WHAT the gate verified
  created_at    TEXT
);
CREATE TABLE IF NOT EXISTS processes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id        TEXT REFERENCES sessions,
  kind          TEXT,                -- 'run' (the lifecycle's own process) | 'agent' (a coding-agent child)
  name          TEXT,                -- '' for the workflow, the agent name for a child
  pid           INTEGER,
  command       TEXT,                -- what the pid was, so a recycled pid is not killed by mistake
  started_at    TEXT, ended_at TEXT  -- ended_at NULL = believed alive
);
CREATE TABLE IF NOT EXISTS agent_sessions (
  run_id        TEXT REFERENCES sessions,
  agent         TEXT,
  coding_agent  TEXT, model TEXT, color TEXT,
  session_id    TEXT,
  context_tokens INTEGER,           -- window occupancy after the agent's last turn
  context_window INTEGER,           -- the model's ceiling; 0/NULL = unknown
  created_at    TEXT, last_used_at TEXT,
  PRIMARY KEY (run_id, agent)
);

-- Every events lookup the visualizer makes is keyed on run_id, and the two hot
-- ones add a type: agentsFor() wants 'agent_start', usage() wants 'agent_end'.
-- Unindexed, each one scans every event the tracer has ever written.
--
-- The second column is load-bearing rather than incidental. The sessions list
-- asks agentsFor() for EVERY run id it just listed, so run_id alone narrows
-- nothing on that query — measured on a 2M-event database it picked the index
-- and stayed at ~3.4s. With type in the index the same query is ~0.7ms, and
-- run_id remains a usable prefix for the cursor poll that has no type.
CREATE INDEX IF NOT EXISTS idx_events_run_id_type ON events(run_id, type);

-- 1.5.x briefly shipped the run_id-only index this one supersedes. It is a
-- strict subset of the composite, so a database that already has it is paying
-- for a second copy of the same prefix and gaining nothing. Dropping an index
-- removes no rows and the statement is a no-op where it never existed.
DROP INDEX IF EXISTS idx_events_run_id;
`

/**
 * Columns added after a schema shipped. CREATE TABLE IF NOT EXISTS never
 * revisits an existing table, so additive changes need an explicit ALTER.
 */
export const MIGRATIONS: ReadonlyArray<readonly [string, string, string]> = [
  ['agent_sessions', 'color', 'TEXT'],
  ['gate_results', 'checks_json', 'TEXT'],
  ['sessions', 'lifecycle', 'TEXT'],
  ['agent_sessions', 'context_tokens', 'INTEGER'],
  ['agent_sessions', 'context_window', 'INTEGER'],
  ['sessions', 'archived', 'INTEGER DEFAULT 0'],
  ['sessions', 'workspace_root', 'TEXT'],
  ['sessions', 'branch', 'TEXT'],
  ['sessions', 'name', 'TEXT'],
  // The VCS root, when it differs from workspace_root -- a workspace nested
  // inside a larger repository. '' for an older row and for the ordinary
  // case where the two are equal; see
  // specs/todos/FIX-WORKSPACE-AND-VCS-ROOTS.md -- 1.5.2.
  ['sessions', 'vcs_root', 'TEXT'],
  ['sessions', 'repository_root', 'TEXT'],
  ['sessions', 'imported_from', 'TEXT'],
]
