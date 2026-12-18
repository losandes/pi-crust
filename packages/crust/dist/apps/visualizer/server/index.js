// packages/visualizer/server/index.ts
import { spawn as spawn2 } from "node:child_process";
import { existsSync as existsSync8, readdirSync, readFileSync as readFileSync5, statSync as statSync5 } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname as dirname6, isAbsolute as isAbsolute3, join as join8, resolve as resolve6, sep as sep3 } from "node:path";

// packages/visualizer/server/abort.ts
import { randomBytes } from "node:crypto";

// packages/core/src/run-liveness/src/run-liveness.ts
import { z } from "zod";
var DIED_REASON = "the run's process is gone and it never closed its record \u2014 it was killed or it crashed";
var pidAlive = (kill) => (pid) => {
  try {
    kill(pid, 0);
    return true;
  } catch (error) {
    return !z.object({ code: z.literal("ESRCH") }).safeParse(error).success;
  }
};
var runLiveness = (alive) => (rows) => rows.length === 0 ? "unknown" : rows.some((row) => row.open && alive(row.pid)) ? "alive" : "dead";

// packages/core/src/typedefs/src/settlement.ts
var succeed = (data) => ({
  status: "ok",
  data
});
var fail = (error) => ({
  status: "error",
  error
});
var safeParseSettlement = (compute) => {
  try {
    return succeed(compute());
  } catch (error) {
    return fail(error instanceof Error ? error : new Error(String(error)));
  }
};
var settledOr = (settlement, fallback) => settlement.status === "ok" ? settlement.data : fallback;

// packages/core/src/sqlite/src/open-database.ts
var loadSqlite = (emitter = process) => {
  const original = emitter.emitWarning;
  const filtered = ((warning, ...args) => {
    const type = typeof args[0] === "string" ? args[0] : args[0]?.type;
    if (type === "ExperimentalWarning" && String(warning).includes("SQLite"))
      return;
    Reflect.apply(original, emitter, [warning, ...args]);
  });
  Reflect.set(emitter, "emitWarning", filtered);
  try {
    return emitter.getBuiltinModule(
      "node:sqlite"
    );
  } finally {
    Reflect.set(emitter, "emitWarning", original);
  }
};
var binding = (value) => value === void 0 ? null : typeof value === "boolean" ? Number(value) : value;
var bindings = (params) => params.map(binding);
var openDatabase = (path, options2 = {}) => {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(path, {
    readOnly: options2.readonly ?? false,
    enableForeignKeyConstraints: false,
    enableDoubleQuotedStringLiterals: true
  });
  return {
    query: (sql) => {
      const statement = db.prepare(sql);
      return {
        all: (...params) => statement.all(...bindings(params)).map((row) => ({ ...row })),
        get: (...params) => {
          const row = statement.get(...bindings(params));
          return row === void 0 ? void 0 : { ...row };
        },
        values: (...params) => {
          const arrays = db.prepare(sql);
          arrays.setReturnArrays(true);
          return arrays.all(...bindings(params));
        },
        run: (...params) => {
          statement.run(...bindings(params));
        }
      };
    },
    run: (sql, params) => {
      if (params === void 0) db.exec(sql);
      else db.prepare(sql).run(...bindings(params));
    },
    exec: (sql) => {
      db.exec(sql);
    },
    transaction: (work) => {
      db.exec("BEGIN");
      try {
        const result = work();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => {
      const keeper = safeParseSettlement(() => {
        if (options2.readonly || path === ":memory:") return void 0;
        db.exec("PRAGMA busy_timeout=0; PRAGMA wal_checkpoint(TRUNCATE);");
        const reader = new DatabaseSync(path, {
          readOnly: true,
          enableForeignKeyConstraints: false,
          enableDoubleQuotedStringLiterals: true
        });
        try {
          reader.prepare("SELECT count(*) FROM sqlite_master").get();
          return reader;
        } catch (error) {
          reader.close();
          throw error;
        }
      });
      try {
        db.close();
      } finally {
        if (keeper.status === "ok") keeper.data?.close();
      }
    }
  };
};

// packages/visualizer/server/writes.ts
import { spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync as existsSync2,
  mkdirSync as mkdirSync2,
  readFileSync,
  statSync as statSync2,
  writeFileSync
} from "node:fs";
import { dirname as dirname3, extname, join as join2, resolve as resolve2 } from "node:path";

// packages/core/src/repository-path/src/read-repository-identity.ts
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename as basename2, dirname, resolve } from "node:path";

// packages/core/src/repository-path/src/repository-path.ts
import { createHash } from "node:crypto";
import { basename } from "node:path";
var LOCAL_DIRNAME = "local";
var repositoryPathFromRemote = (url) => {
  const trimmed = url.trim();
  const scheme = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//.exec(trimmed)?.[0];
  const colon = trimmed.indexOf(":");
  const slash = trimmed.indexOf("/");
  const path = scheme === void 0 ? colon >= 0 && (slash < 0 || colon < slash) ? trimmed.slice(colon + 1) : void 0 : scheme.toLowerCase() === "file://" ? void 0 : trimmed.slice(scheme.length).split("/").slice(1).join("/");
  if (path === void 0) return void 0;
  const segments = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "").split("/");
  return segments.length >= 2 && segments.every(
    (segment) => segment !== "" && segment !== "." && segment !== ".." && !/[\\\0]/.test(segment)
  ) ? segments : void 0;
};
var repositoryPathOf = (identity) => (identity.originUrl === void 0 ? void 0 : repositoryPathFromRemote(identity.originUrl)) ?? [
  LOCAL_DIRNAME,
  `${basename(identity.primaryClone)}-${createHash("sha256").update(identity.primaryClone, "utf8").digest("hex").slice(0, 8)}`
];

// packages/core/src/repository-path/src/read-repository-identity.ts
var gitOutput = (cwd, args) => settledOr(
  safeParseSettlement(() => {
    const result = spawnSync("git", [...args], { cwd, encoding: "utf8" });
    return result.status === 0 ? result.stdout.trim() || void 0 : void 0;
  }),
  void 0
);
var realPath = (path) => settledOr(
  safeParseSettlement(() => realpathSync(path)),
  resolve(path)
);
var readRepositoryIdentity = (cwd) => {
  const common = gitOutput(cwd, ["rev-parse", "--git-common-dir"]);
  const commonDir = common === void 0 ? void 0 : realPath(resolve(cwd, common));
  return {
    originUrl: gitOutput(cwd, ["remote", "get-url", "origin"]),
    primaryClone: commonDir === void 0 ? realPath(cwd) : basename2(commonDir) === ".git" ? dirname(commonDir) : commonDir
  };
};
var repositoryPathAt = (cwd) => repositoryPathOf(readRepositoryIdentity(cwd));

// packages/core/src/run-directories/src/run-directories.ts
import { existsSync, mkdirSync, statSync } from "node:fs";
import { basename as basename3, dirname as dirname2, join } from "node:path";
import { z as z2 } from "zod";
var RUN_DIRECTORIES_SCHEMA = `
CREATE TABLE IF NOT EXISTS run_directories (
  run_id TEXT PRIMARY KEY,
  repository_dir TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS repository_directories (
  path TEXT PRIMARY KEY
);
`;
var sessionsDirIn = (dataDir) => join(dataDir, "sessions");
var tableExists = (db, name) => db.query(
  `SELECT
  m.name
FROM sqlite_master AS m
WHERE m.name = ?
  AND m.type = ?`
).get(name, "table") !== void 0;
var rowFor = (db, runId) => db.query(
  `SELECT
  r.repository_dir
FROM run_directories AS r
WHERE r.run_id = ?`
).get(runId);
var pathFromRow = (row) => {
  const parsed = z2.object({ repository_dir: z2.string() }).safeParse(row);
  if (!parsed.success) return void 0;
  const parts = parsed.data.repository_dir.split("/");
  return parts.every(
    (part) => part !== "" && part !== "." && part !== ".." && !/[\\\0]/.test(part)
  ) ? parts : void 0;
};
var withReader = (store, fallback, read) => {
  if (!existsSync(store.dbPath)) return fallback;
  return settledOr(
    safeParseSettlement(() => {
      const db = openDatabase(store.dbPath, { readonly: true });
      try {
        return tableExists(db, "run_directories") ? read(db) : fallback;
      } finally {
        db.close();
      }
    }),
    fallback
  );
};
var registeredRepositoryPath = (store) => (runId) => withReader(
  store,
  void 0,
  (db) => pathFromRow(rowFor(db, runId))
);
var resolveRunDirectory = (store) => (runId) => join(
  store.sessionsDir,
  ...registeredRepositoryPath(store)(runId) ?? [],
  runId
);
var runIdTaken = (store) => (candidate) => existsSync(join(store.sessionsDir, candidate)) || withReader(store, false, (db) => rowFor(db, candidate) !== void 0);
var grouping = (db, path) => db.query(
  `SELECT
  r.path
FROM repository_directories AS r
WHERE r.path = ?`
).get(path) !== void 0;
var directoryExists = (path) => settledOr(
  safeParseSettlement(() => statSync(path).isDirectory()),
  false
);
var answerRow = (store, runId, row) => {
  const path = pathFromRow(row);
  return path === void 0 ? fail(
    new Error(
      `run '${runId}' has an invalid stored directory ${JSON.stringify(row)} beneath ${store.sessionsDir}`
    )
  ) : succeed(join(store.sessionsDir, ...path, runId));
};
var decideClaim = (db, store, runId, repositoryPath) => {
  const row = rowFor(db, runId);
  if (row !== void 0) return answerRow(store, runId, row);
  const flat = join(store.sessionsDir, runId);
  if (directoryExists(flat))
    return grouping(db, runId) ? fail(
      new Error(`run '${runId}' conflicts with grouping directory ${flat}`)
    ) : succeed(flat);
  const target = join(store.sessionsDir, ...repositoryPath, runId);
  const valid = pathFromRow({ repository_dir: repositoryPath.join("/") });
  if (valid === void 0 || valid.length !== repositoryPath.length || repositoryPath.length < 2)
    return fail(new Error(`run '${runId}' has an invalid directory ${target}`));
  const prefixes = repositoryPath.map(
    (_, index) => repositoryPath.slice(0, index + 1)
  );
  const conflict = prefixes.find((prefix) => {
    const dir = join(store.sessionsDir, ...prefix);
    const id = basename3(dir);
    const registered = rowFor(db, id);
    if (registered !== void 0) {
      const path = pathFromRow(registered);
      return path !== void 0 && join(store.sessionsDir, ...path, id) === dir;
    }
    return prefix.length === 1 && !grouping(db, id) && (existsSync(dir) || tableExists(db, "sessions") && db.query(
      `SELECT
  s.run_id
FROM sessions AS s
WHERE s.run_id = ?`
    ).get(id) !== void 0);
  });
  if (conflict !== void 0) {
    const dir = join(store.sessionsDir, ...conflict);
    return fail(
      new Error(
        `run '${runId}' conflicts with ${dir}, which belongs to run '${basename3(dir)}'; pruning or renaming is the developer's to do`
      )
    );
  }
  if (grouping(db, [...repositoryPath, runId].join("/")) || existsSync(target))
    return fail(new Error(`run '${runId}' conflicts with directory ${target}`));
  for (const prefix of prefixes)
    db.run(
      `INSERT INTO repository_directories (
  path
)
VALUES (
  ?
)
ON CONFLICT(path) DO NOTHING`,
      [prefix.join("/")]
    );
  db.run(
    `INSERT INTO run_directories (
  run_id,
  repository_dir
)
VALUES (
  ?,
  ?
)
ON CONFLICT(run_id) DO NOTHING`,
    [runId, repositoryPath.join("/")]
  );
  return answerRow(store, runId, rowFor(db, runId));
};
var claimRunDirectory = (store) => (runId, repositoryPath) => {
  const result = safeParseSettlement(() => {
    mkdirSync(dirname2(store.dbPath), { recursive: true });
    const db = openDatabase(store.dbPath);
    try {
      db.exec("PRAGMA busy_timeout=5000");
      db.exec(RUN_DIRECTORIES_SCHEMA);
      db.exec("BEGIN IMMEDIATE");
      const claim = safeParseSettlement(
        () => decideClaim(db, store, runId, repositoryPath)
      );
      const answer2 = claim.status === "ok" ? claim.data : claim;
      if (answer2.status === "error") {
        db.exec("ROLLBACK");
        return answer2;
      }
      const committed = safeParseSettlement(() => db.exec("COMMIT"));
      if (committed.status === "error") {
        db.exec("ROLLBACK");
        return committed;
      }
      return answer2;
    } finally {
      db.close();
    }
  });
  const answer = result.status === "ok" ? result.data : result;
  return answer.status === "ok" ? answer : fail(
    new Error(
      `run '${runId}' could not claim ${join(store.sessionsDir, ...repositoryPath, runId)}: ${answer.error.message}`
    )
  );
};

// packages/visualizer/server/writes.ts
import { z as z3 } from "zod";
var TOKEN_HEADER = "x-crust-token";
var json = (data, status) => new Response(JSON.stringify(data), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  }
});
var sameSecret = (given, expected) => {
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < given.length; index += 1) {
    diff |= given.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return diff === 0;
};
var refuseUnlessAuthorised = (req) => {
  const expected = (process.env.CRUST_TOKEN ?? "").trim();
  if (expected === "") {
    return json(
      {
        error: `writes are disabled: set CRUST_TOKEN on the server and send it as the ${TOKEN_HEADER} header`
      },
      503
    );
  }
  const given = (req.headers.get(TOKEN_HEADER) ?? "").trim();
  return sameSecret(given, expected) ? void 0 : json({ error: "unauthorised" }, 401);
};
var sessionDir = (dbPath, runId) => resolveRunDirectory({ dbPath, sessionsDir: sessionsDirIn(dirname3(dbPath)) })(
  runId
);
var PROGRAM_EXTENSION = extname(import.meta.filename);
var PROGRAM_DIR = PROGRAM_EXTENSION === ".ts" ? "src" : "runtime";
var ownRuntimeFor = (serverDir, extension) => extension === ".ts" ? resolve2(serverDir, "..", "..", "crust", "src") : resolve2(serverDir, "..", "..", "..", "runtime");
var OWN_RUNTIME = ownRuntimeFor(import.meta.dirname, PROGRAM_EXTENSION);
var crustRuntime = (env = process.env, own = OWN_RUNTIME) => {
  const configured = (env.CRUST_HOME ?? "").trim();
  const runtime = configured === "" ? own : join2(configured, PROGRAM_DIR);
  return existsSync2(join2(runtime, `cli${PROGRAM_EXTENSION}`)) ? runtime : void 0;
};
var NO_RUNTIME = `cannot find pi-crust: CRUST_HOME names a directory without ${PROGRAM_DIR}/cli${PROGRAM_EXTENSION}. Unset CRUST_HOME, or set it to a pi-crust CLI package directory, which is packages/crust in a checkout.`;
var NO_WORKING_TREE = (runId) => `cannot act on ${runId}: its working tree is not recorded or no longer exists`;
var existingDirectory = (path) => typeof path === "string" && existsSync2(path) && statSync2(path).isDirectory();
var runWorkingTree = (workspaceRoot, sessionDirectory) => {
  if (existingDirectory(workspaceRoot)) return workspaceRoot;
  const invocation = safeParseSettlement(() => {
    const parsed = z3.object({ cwd: z3.string() }).safeParse(
      JSON.parse(
        readFileSync(join2(sessionDirectory, "invocation.json"), "utf8")
      )
    );
    return parsed.success && existingDirectory(parsed.data.cwd) ? parsed.data.cwd : void 0;
  });
  return invocation.status === "ok" ? invocation.data : void 0;
};
var startupFailure = (dbPath, runId) => {
  const logs = ["spawn.log", "resume.log"].map((name) => join2(sessionDir(dbPath, runId), name)).filter((path) => existsSync2(path));
  const text = logs.map((path) => readFileSync(path, "utf8").trim()).filter((contents) => contents !== "").join("\n");
  return text === "" ? void 0 : text.split("\n").slice(-12).join("\n");
};
var KINDS = ["steer", "follow_up", "abort"];
var isInboxKind = (value) => typeof value === "string" && KINDS.includes(value);
var runCrust = (dbPath, cwd, argv, env = process.env, spawnChild = spawn) => {
  const runtime = crustRuntime(env);
  if (runtime === void 0)
    return Promise.resolve({ ok: false, code: -1, output: NO_RUNTIME });
  const spawned = safeParseSettlement(
    () => spawnChild(
      process.execPath,
      [join2(runtime, `cli${PROGRAM_EXTENSION}`), ...argv],
      {
        cwd,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...env, CRUST_DB: dbPath, CRUST_DATA_DIR: dirname3(dbPath) }
      }
    )
  );
  if (spawned.status === "error")
    return Promise.resolve({
      ok: false,
      code: -1,
      output: spawned.error.message
    });
  const child = spawned.data;
  return new Promise((resolve7) => {
    let output = "";
    const collect = (chunk) => {
      output += chunk.toString();
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    child.on(
      "error",
      (error) => resolve7({ ok: false, code: -1, output: error.message })
    );
    child.on(
      "close",
      (code) => resolve7({ ok: code === 0, code: code ?? -1, output })
    );
  });
};
var startConsult = (dbPath, cwd, runId, activity, mode, question, env = process.env, spawnChild = spawn) => {
  const runtime = crustRuntime(env);
  if (runtime === void 0) {
    return { started: false, pid: void 0, log: "", reason: NO_RUNTIME };
  }
  const dir = sessionDir(dbPath, runId);
  mkdirSync2(dir, { recursive: true });
  const log = join2(dir, "consult.log");
  const child = spawnChild(
    process.execPath,
    [join2(runtime, `cli${PROGRAM_EXTENSION}`), mode, runId, activity, question],
    {
      cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      // The consult must read the SAME trace this server is serving, which
      // is not necessarily the one its cwd would resolve to.
      env: { ...env, CRUST_DB: dbPath, CRUST_DATA_DIR: dirname3(dbPath) }
    }
  );
  child.stdout?.on("data", (chunk) => appendFileSync(log, chunk));
  child.stderr?.on("data", (chunk) => appendFileSync(log, chunk));
  child.unref();
  return { started: true, pid: child.pid, log, reason: "" };
};
var freshRunId = (dbPath, mint = () => Math.random().toString(16).slice(2, 10)) => {
  const candidate = mint();
  return runIdTaken({ dbPath, sessionsDir: sessionsDirIn(dirname3(dbPath)) })(
    candidate
  ) ? freshRunId(dbPath, mint) : candidate;
};
var startRun = (dbPath, cwd, lifecycle, prompt, extraArgs, env = process.env, spawnChild = spawn, placeAt = repositoryPathAt) => {
  const runtime = crustRuntime(env);
  if (runtime === void 0) {
    return { run_id: "", pid: void 0, log: "", reason: NO_RUNTIME };
  }
  const runId = freshRunId(dbPath);
  const claimed = claimRunDirectory({
    dbPath,
    sessionsDir: sessionsDirIn(dirname3(dbPath))
  })(runId, placeAt(cwd));
  if (claimed.status === "error")
    return {
      run_id: "",
      pid: void 0,
      log: "",
      reason: claimed.error.message
    };
  const logDir = claimed.data;
  mkdirSync2(logDir, { recursive: true });
  const log = join2(logDir, "spawn.log");
  writeFileSync(log, "", "utf8");
  const child = spawnChild(
    process.execPath,
    [
      join2(runtime, `cli${PROGRAM_EXTENSION}`),
      "run",
      prompt,
      "--lifecycle",
      lifecycle,
      "--run-id",
      runId,
      ...extraArgs
    ],
    {
      cwd,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...env, CRUST_DB: dbPath, CRUST_DATA_DIR: dirname3(dbPath) }
    }
  );
  child.stdout?.on("data", (chunk) => appendFileSync(log, chunk));
  child.stderr?.on("data", (chunk) => appendFileSync(log, chunk));
  child.unref();
  return { run_id: runId, pid: child.pid, log, reason: "" };
};

// packages/visualizer/server/abort.ts
var STOP_BOUND_MS = 5e3;
var ABORT_VERDICT_POLL_MS = 100;
var ABORT_NOT_EFFECTIVE_EVENT = "abort_not_effective";
var abortRun = (ports) => async (runId, from) => {
  const requestedAt = new Date(ports.now()).toISOString();
  const ineffective = (reason) => {
    ports.record(runId, { from, at: requestedAt, reason });
    return {
      outcome: "not_effective",
      run_id: runId,
      requested_at: requestedAt,
      reason
    };
  };
  const initial2 = ports.state(runId);
  if (initial2.status !== "running")
    return ineffective(
      `the run is not running \u2014 its status is ${initial2.status}`
    );
  if (initial2.liveness === "dead")
    return ineffective(
      "the run's process is gone \u2014 it died without closing its record"
    );
  if (initial2.liveness === "unknown")
    return ineffective("no live process is recorded for this run");
  const posted = await ports.post(runId, from);
  if (!posted.ok) return ineffective(posted.output);
  const deadline = ports.now() + STOP_BOUND_MS;
  while (ports.now() < deadline) {
    await ports.sleep(ABORT_VERDICT_POLL_MS);
    const state = ports.state(runId);
    if (state.status === "stopped" && state.liveness !== "alive")
      return { outcome: "stopped", run_id: runId, requested_at: requestedAt };
    if (state.status !== "running" && state.status !== "stopped")
      return ineffective(
        `the run ended on its own before the abort was read \u2014 its status is ${state.status}`
      );
  }
  return ineffective(
    "the run was alive and had not stopped 5 seconds after the abort was requested"
  );
};
var recordAbortNotEffective = (dbPath) => (runId, entry) => {
  const db = openDatabase(dbPath);
  try {
    db.run("PRAGMA busy_timeout=5000;");
    db.run(
      `insert into events (
  event_id,
  run_id,
  type,
  name,
  payload_json,
  started_at
) values (?, ?, ?, ?, ?, ?)`,
      [
        `evt_abort_${randomBytes(8).toString("hex")}`,
        runId,
        "log",
        ABORT_NOT_EFFECTIVE_EVENT,
        JSON.stringify(entry),
        entry.at
      ]
    );
  } finally {
    db.close();
  }
};
var liveAbortPorts = (db, alive = pidAlive((pid) => process.kill(pid, 0)), env = process.env) => ({
  state: (runId) => ({
    status: db.session(runId)?.status ?? "",
    liveness: runLiveness(alive)(db.runProcesses([runId]).get(runId) ?? [])
  }),
  post: async (runId, _from) => {
    const cwd = runWorkingTree(
      db.session(runId)?.workspace_root ?? void 0,
      sessionDir(db.path, runId)
    );
    return cwd === void 0 ? { ok: false, output: NO_WORKING_TREE(runId) } : await runCrust(db.path, cwd, ["message", runId, "--kind", "abort"], env);
  },
  record: recordAbortNotEffective(db.path),
  sleep: (ms) => new Promise((resolve7) => setTimeout(resolve7, ms)),
  now: Date.now
});

// packages/visualizer/server/colors.ts
import { devNull } from "node:os";
import { join as join3 } from "node:path";
import { z as z4 } from "zod";
var UNREADABLE_LISTING = "cannot read the output of crust config --json as a list of settings";
var RUN_REQUIRED = "run is required: name the run whose colours to report as ?run=<run_id>";
var colorDirectory = (isDirectory) => (roots) => {
  const recorded = roots.recorded.filter(
    (root) => root !== void 0 && root.trim() !== ""
  );
  const candidates = recorded.length > 0 ? recorded : [roots.workspace].filter(
    (root) => root !== void 0 && root.trim() !== ""
  );
  const cwd = candidates.find(isDirectory);
  return cwd === void 0 ? { cwd: roots.store, findRepository: false } : { cwd, findRepository: true };
};
var emptyColors = (problem) => ({
  activities: {},
  lanes: {},
  problem
});
var colorsFromListing = (stdout) => {
  const parsed = safeParseSettlement(() => JSON.parse(stdout));
  if (parsed.status === "error") return emptyColors(UNREADABLE_LISTING);
  const listing = z4.array(
    z4.object({
      key: z4.string(),
      source: z4.string(),
      value: z4.unknown().optional()
    })
  ).safeParse(parsed.data);
  if (!listing.success) return emptyColors(UNREADABLE_LISTING);
  const byName = (pattern) => Object.fromEntries(
    listing.data.flatMap(({ key, value }) => {
      if (typeof value !== "string" || value.trim() === "") return [];
      const name = pattern.exec(key)?.[1];
      return name === void 0 ? [] : [[name, value]];
    })
  );
  return {
    activities: byName(/^(?:activities|planners|terminal)\.(.+)\.color$/),
    lanes: byName(/^lanes\.(.+)\.color$/),
    problem: ""
  };
};
var currentColors = ({ env, spawnChild }) => (place) => {
  const runtime = crustRuntime(env);
  if (runtime === void 0) return Promise.resolve(emptyColors(NO_RUNTIME));
  const listing = place.findRepository ? ["config", "--json"] : ["config", "--json", "--config", devNull];
  const spawned = safeParseSettlement(
    () => spawnChild(
      process.execPath,
      [join3(runtime, `cli${PROGRAM_EXTENSION}`), ...listing],
      { cwd: place.cwd, stdio: ["ignore", "pipe", "pipe"], env }
    )
  );
  if (spawned.status === "error")
    return Promise.resolve(emptyColors(spawned.error.message));
  const child = spawned.data;
  return new Promise((resolve7) => {
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => resolve7(emptyColors(error.message)));
    child.on(
      "close",
      (code) => resolve7(
        code === 0 ? colorsFromListing(stdout) : emptyColors(
          stderr.trim() || `crust config --json exited with status ${code ?? -1}`
        )
      )
    );
  });
};

// packages/visualizer/server/handoff.ts
import { existsSync as existsSync3, readFileSync as readFileSync2 } from "node:fs";
import { join as join4 } from "node:path";
var HANDOFF_POINTER_FILENAME = "handoff-dir";
var handoffDirFor = (runDir) => {
  const pointer = join4(runDir, HANDOFF_POINTER_FILENAME);
  if (existsSync3(pointer)) {
    const recorded = readFileSync2(pointer, "utf8").trim();
    if (recorded !== "") return recorded;
  }
  return join4(runDir, "context_handoff");
};

// packages/visualizer/server/poll-interval.ts
var DEFAULT_POLL_MS = 500;
var pollMsFromEnv = (env = process.env) => {
  const value = env.CRUST_POLL_MS ?? "";
  const parsed = Number(value);
  return /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(parsed) ? parsed : DEFAULT_POLL_MS;
};

// packages/visualizer/server/redaction.ts
import { homedir } from "node:os";
var redactPathsFromEnv = (env = process.env) => env.CRUST_REDACT_PATHS !== "false";
var homeDirFromEnv = (env = process.env, osHome = homedir) => env.HOME?.trim() ? env.HOME : osHome();

// packages/visualizer/server/registry.ts
import { existsSync as existsSync5 } from "node:fs";

// packages/visualizer/server/db.ts
import { existsSync as existsSync4 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { dirname as dirname4, isAbsolute, join as join5, resolve as resolve3 } from "node:path";
import { z as z10 } from "zod";

// packages/visualizer/shared/exhausted-returns.ts
import { z as z5 } from "zod";
var EXHAUSTED_RETURN_DESCRIPTION = "did not run \u2014 no attempts left";
var payloadSchema = z5.object({
  from: z5.string().min(1),
  attempts: z5.unknown().optional(),
  spent: z5.unknown().optional()
});
var latestRun = (activityRuns, runId, name, at) => activityRuns.filter(
  (run) => run.run_id === runId && run.name === name && Number.isFinite(Date.parse(run.started_at ?? "")) && Date.parse(run.started_at ?? "") <= at
).toSorted(
  (a, b) => Date.parse(b.started_at ?? "") - Date.parse(a.started_at ?? "") || (b.seq ?? 0) - (a.seq ?? 0)
).at(0);
var deriveExhaustedReturns = (events, regressions, activityRuns) => events.toSorted((a, b) => a.rowid - b.rowid).flatMap((event) => {
  if (event.type !== "log" || event.name !== "regression_exhausted")
    return [];
  const at = Date.parse(event.started_at ?? "");
  if (!Number.isFinite(at)) return [];
  const json3 = safeParseSettlement(
    () => JSON.parse(event.payload_json ?? "{}")
  );
  if (json3.status === "error") return [];
  const payload = payloadSchema.safeParse(json3.data);
  if (!payload.success || payload.data.from.startsWith("tasks:")) return [];
  const { from, attempts, spent } = payload.data;
  const asker = latestRun(activityRuns, event.run_id, from, at);
  const regression = asker && regressions.get(asker.activity_run_id);
  if (!regression?.to) return [];
  const destination = latestRun(
    activityRuns,
    event.run_id,
    regression.to,
    at
  );
  return [
    {
      block: {
        activity_run_id: `exhausted:${event.event_id}`,
        run_id: event.run_id,
        seq: null,
        name: regression.to,
        kind: destination === void 0 ? "code" : destination.kind,
        owner: destination === void 0 ? "pi-crust" : destination.owner,
        description: EXHAUSTED_RETURN_DESCRIPTION,
        status: "fail",
        error: null,
        started_at: event.started_at,
        ended_at: null
      },
      from,
      because: regression.because,
      budget: typeof attempts === "number" && Number.isFinite(attempts) && Array.isArray(spent) ? {
        attempts,
        spent: spent.filter(
          (item) => typeof item === "string"
        )
      } : void 0
    }
  ];
});

// packages/visualizer/shared/failed-attempts.ts
import { z as z6 } from "zod";
var RETURN_GATES = /* @__PURE__ */ new Set([
  "tasks:before",
  "tasks:deliver"
]);
var payloadSchema2 = z6.object({
  checks: z6.unknown().optional(),
  was: z6.unknown().optional()
});
var checkSchema = z6.object({ ok: z6.literal(false), item: z6.string() });
var deriveFailedAttempts = (activityRuns, events) => {
  const failures = events.flatMap((event) => {
    if (!event.activity_run_id) return [];
    const gate = event.type === "gate_fail" && !!event.name && !RETURN_GATES.has(event.name);
    const supersession = event.type === "log" && event.name === "attempt_superseded";
    if (!(gate || supersession)) return [];
    const json3 = safeParseSettlement(
      () => JSON.parse(event.payload_json ?? "{}")
    );
    const payload = payloadSchema2.safeParse(
      json3.status === "ok" ? json3.data : void 0
    );
    if (!gate && (!payload.success || payload.data.was !== "fail")) return [];
    const checks = payload.success && Array.isArray(payload.data.checks) ? payload.data.checks : [];
    const items = checks.flatMap((check) => {
      const parsed = checkSchema.safeParse(check);
      return parsed.success ? [parsed.data.item] : [];
    });
    return [
      {
        id: event.activity_run_id,
        checks: gate && event.name ? [{ gate: event.name, items }] : []
      }
    ];
  });
  return new Map(
    activityRuns.flatMap((run) => {
      if (run.status !== "superseded") return [];
      const matching = failures.filter(({ id }) => id === run.activity_run_id);
      return run.error || matching.length > 0 ? [
        [
          run.activity_run_id,
          { checks: matching.flatMap(({ checks }) => checks) }
        ]
      ] : [];
    })
  );
};

// packages/visualizer/shared/gate-only-failed-tasks.ts
import { z as z7 } from "zod";
var TASK_GATES = /* @__PURE__ */ new Set([
  "tasks",
  "tasks:after",
  "tasks:before",
  "tasks:deliver"
]);
var payloadSchema3 = z7.object({ checks: z7.array(z7.unknown()) });
var checkSchema2 = z7.object({ ok: z7.literal(false), item: z7.string().min(1) });
var deriveGateOnlyFailedTasks = (events) => {
  const firstEnd = Math.min(
    ...events.filter((event) => event.type === "log" && event.name === "task_end").map((event) => event.rowid)
  );
  return events.toSorted((a, b) => a.rowid - b.rowid).flatMap((event) => {
    if (event.type !== "gate_fail" || !TASK_GATES.has(event.name ?? "") || !event.event_id || !Number.isFinite(Date.parse(event.started_at ?? "")) || firstEnd < event.rowid)
      return [];
    const json3 = safeParseSettlement(
      () => JSON.parse(event.payload_json ?? "{}")
    );
    if (json3.status === "error") return [];
    const payload = payloadSchema3.safeParse(json3.data);
    if (!payload.success) return [];
    return payload.data.checks.flatMap((check, index) => {
      const parsed = checkSchema2.safeParse(check);
      if (!parsed.success) return [];
      const { item } = parsed.data;
      return [
        {
          activity_run_id: `task-verdict:${event.event_id}:${index}`,
          run_id: event.run_id,
          seq: null,
          name: item.startsWith("task ") ? item.slice(5) : item,
          kind: "code",
          owner: "pi-crust",
          description: "repository task",
          status: "fail",
          error: null,
          started_at: event.started_at,
          ended_at: event.started_at
        }
      ];
    });
  });
};

// packages/visualizer/shared/regressions.ts
import { z as z8 } from "zod";
var reportSchema = z8.object({
  approved: z8.unknown().optional(),
  blocking: z8.unknown().optional(),
  regress_to: z8.unknown().optional()
});
var returnSchema = z8.object({
  activity: z8.unknown().optional(),
  because: z8.unknown().optional()
});
var decidingReports = (envelopes) => new Map(
  envelopes.flatMap(
    (envelope) => envelope.valid === 1 && envelope.activity_run_id ? [[envelope.activity_run_id, envelope]] : []
  )
);
var deriveRegressions = (envelopes) => new Map(
  [...decidingReports(envelopes)].flatMap(([id, envelope]) => {
    const json3 = safeParseSettlement(
      () => JSON.parse(envelope.payload_json ?? "null")
    );
    if (json3.status === "error") return [];
    const report = reportSchema.safeParse(json3.data);
    if (!report.success) return [];
    const rejected = envelope.output_type === "ReviewOutput" && report.data.approved !== true;
    const destination = returnSchema.safeParse(report.data.regress_to);
    const to = destination.success && typeof destination.data.activity === "string" ? destination.data.activity : "";
    const because = to && destination.success && typeof destination.data.because === "string" ? destination.data.because : "";
    const blocking = rejected && Array.isArray(report.data.blocking) ? report.data.blocking.filter(
      (item) => typeof item === "string"
    ) : [];
    return rejected || to ? [[id, { rejected, to, because, blocking }]] : [];
  })
);

// packages/visualizer/shared/task-blocks.ts
import { z as z9 } from "zod";
var payloadSchema4 = z9.object({
  task: z9.string().min(1),
  execution: z9.string().min(1),
  moment: z9.unknown().optional(),
  passed: z9.unknown().optional()
});
var DESCRIPTIONS = {
  change: "repository task, run after a change",
  after: "repository task, run after the stage",
  before: "repository task, run before the stage",
  deliver: "repository task, run before delivery"
};
var taskBlocks = (events, activityRuns, running) => {
  const tasks = events.flatMap((event) => {
    if (event.type !== "log" || event.name !== "task_start" && event.name !== "task_end" || !Number.isFinite(Date.parse(event.started_at ?? "")))
      return [];
    const json3 = safeParseSettlement(
      () => JSON.parse(event.payload_json ?? "{}")
    );
    if (json3.status === "error") return [];
    const parsed = payloadSchema4.safeParse(json3.data);
    if (!parsed.success) return [];
    const payload = parsed.data;
    return [
      {
        event,
        task: payload.task,
        execution: payload.execution,
        moment: payload.moment,
        passed: payload.passed
      }
    ];
  }).toSorted((a, b) => a.event.rowid - b.event.rowid);
  const drawable = tasks.filter(
    ({ event, execution }) => event.name === "task_end" ? Number.isFinite(Date.parse(event.ended_at ?? "")) : running && !tasks.some(
      (other) => other.event.name === "task_end" && other.execution === execution || Date.parse(other.event.started_at ?? "") > Date.parse(event.started_at ?? "")
    ) && !activityRuns.some(
      (run) => Date.parse(run.started_at ?? "") > Date.parse(event.started_at ?? "")
    )
  );
  return drawable.filter(
    (task, index) => drawable.findIndex((other) => other.execution === task.execution) === index
  ).map(
    ({ event, task, execution, moment, passed }) => ({
      block: {
        activity_run_id: `task:${execution}`,
        run_id: event.run_id,
        seq: null,
        name: task,
        kind: "code",
        owner: "pi-crust",
        description: typeof moment === "string" && Object.hasOwn(DESCRIPTIONS, moment) ? DESCRIPTIONS[moment] ?? "repository task" : "repository task",
        status: event.name === "task_end" ? passed === true ? "success" : "fail" : "running",
        error: null,
        started_at: event.started_at,
        ended_at: event.name === "task_end" ? event.ended_at : null
      },
      selects: activityRuns.some(
        (run) => run.activity_run_id === event.activity_run_id
      ) ? event.activity_run_id ?? void 0 : void 0
    })
  ).toSorted(
    (a, b) => Date.parse(a.block.started_at ?? "") - Date.parse(b.block.started_at ?? "")
  );
};

// packages/visualizer/server/liveness.ts
var presentRun = (facts) => (run) => {
  if (run.session.status !== "running" || facts.liveness !== "dead")
    return run;
  const endedAt = facts.lastEventAt ?? run.session.started_at;
  return {
    session: { ...run.session, status: "fail", ended_at: endedAt },
    activityRuns: run.activityRuns.map(
      (row) => row.status === "running" ? {
        ...row,
        status: "fail",
        error: row.error ?? DIED_REASON,
        ended_at: endedAt
      } : row
    )
  };
};

// packages/visualizer/server/db.ts
var DEFAULT_DB_RELATIVE = ".pi-crust/data/crust.db";
var MAX_LIMIT = 1e3;
var DEFAULT_LIMIT = 500;
var failureEventSchema = z10.object({
  rowid: z10.number(),
  event_id: z10.string().nullable().transform((id) => id ?? ""),
  run_id: z10.string(),
  activity_run_id: z10.string().nullable(),
  parent_id: z10.string().nullable(),
  type: z10.enum(["gate_fail", "log"]),
  name: z10.string().nullable(),
  payload_json: z10.string().nullable(),
  tokens: z10.number().nullable(),
  started_at: z10.string().nullable(),
  ended_at: z10.string().nullable()
});
var supersessionEventSchema = failureEventSchema.pick({
  activity_run_id: true,
  type: true,
  name: true,
  payload_json: true
});
var exhaustedEventSchema = z10.object({
  rowid: z10.number(),
  event_id: z10.string(),
  run_id: z10.string(),
  activity_run_id: z10.string().nullable(),
  parent_id: z10.string().nullable(),
  type: z10.literal("log"),
  name: z10.literal("regression_exhausted"),
  payload_json: z10.string().nullable(),
  tokens: z10.number().nullable(),
  started_at: z10.string().nullable(),
  ended_at: z10.string().nullable()
});
var expandHome = (value, home) => value === "~" || value.startsWith("~/") ? join5(home, value.slice(1)) : value;
function resolveDbPath(argv = process.argv, env = process.env) {
  const flagIndex = argv.indexOf("--db");
  const inline = argv.find((a) => a.startsWith("--db="));
  const raw = expandHome(
    (flagIndex === -1 ? void 0 : argv[flagIndex + 1]) ?? inline?.slice("--db=".length) ?? env.CRUST_DB ?? join5(env.HOME ?? homedir2(), ".pi-crust", "data", "crust.db"),
    env.HOME ?? homedir2()
  );
  return isAbsolute(raw) ? raw : resolve3(process.cwd(), raw);
}
var withRepository = (session) => {
  const { repository_root: root, ...rest } = session;
  return typeof root === "string" && root !== "" ? {
    ...rest,
    repository_root: root,
    repository: root.split("/").filter(Boolean).at(-1) ?? root
  } : rest;
};
var PiCrustDb = class {
  constructor(path, label = "", alive = pidAlive(
    (pid) => process.kill(pid, 0)
  )) {
    this.alive = alive;
    if (!existsSync4(path)) {
      throw new Error(
        `crust.db not found at ${path}
The default trace is ~/.pi-crust/data/crust.db; use CRUST_DATA_DIR when starting a run, or --db <path> or CRUST_DB=<path> to read another trace.`
      );
    }
    this.path = path;
    this.label = label;
    this.sessionsDir = resolve3(sessionsDirIn(dirname4(path)));
    this.db = openDatabase(path, { readonly: true });
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.db.exec("PRAGMA synchronous = NORMAL");
    const mode = this.db.query("PRAGMA journal_mode").get();
    this.journalMode = mode?.journal_mode ?? "unknown";
    if (this.journalMode.toLowerCase() !== "wal") {
      process.stderr.write(
        `[db] journal_mode is "${this.journalMode}", expected "wal" \u2014 live reads during agent writes may block
`
      );
    }
  }
  alive;
  path;
  /**
   * Which workspace this database IS.
   *
   * Stamped onto every session row the instance returns, so a run's workspace
   * is which database answered rather than a column that can disagree with
   * where the run actually is.
   */
  label;
  /**
   * Where the lifecycle session dirs live: the resolved run directory's `{agent}/` subdirectory.
   * The database always sits in data_dir, so session directories are its siblings.
   */
  sessionsDir;
  journalMode;
  db;
  /** Opened on first archive and kept; null until then. */
  writer = null;
  /** Cache for optionalColumn(), keyed "table.column". Only ever false → true. */
  columnCache = /* @__PURE__ */ new Map();
  /**
   * A SELECT fragment for a column the tracer adds by migration.
   *
   * We open readonly and cannot run those ALTERs ourselves, so selecting one
   * blindly would throw "no such column" on every request against a db an older
   * tracer wrote. Instead we probe and substitute NULL, which reads downstream
   * as "this db predates the column" — the same thing the UI shows for a row
   * the migration didn't backfill.
   *
   * The probe re-runs while the column is missing, because the tracer's ALTER
   * can land while we're serving: a startup-only check would keep returning
   * NULL for the rest of the process even after the data arrived. Once seen,
   * a column never goes away, so it latches.
   */
  hasColumn(table2, column) {
    const key = `${table2}.${column}`;
    if (!this.columnCache.get(key)) {
      const cols = this.db.query(`PRAGMA table_info(${table2})`).all();
      this.columnCache.set(
        key,
        cols.some((c) => c.name === column)
      );
    }
    return this.columnCache.get(key) ?? false;
  }
  optionalColumn(table2, column) {
    return this.hasColumn(table2, column) ? column : `NULL AS ${column}`;
  }
  close() {
    this.writer?.close();
    this.db.close();
  }
  /**
   * Archive or restore a session — the only write in this process.
   *
   * busy_timeout matters: a run may be mid-insert on the same WAL db, and a
   * click should wait its turn rather than fail. Returns false when the id
   * does not exist, so the route can 404 instead of silently succeeding.
   */
  setArchived(runId, archived) {
    if (!this.hasColumn("sessions", "archived")) {
      throw new Error(
        "this db predates the archived column \u2014 run any lifecycle once to migrate it"
      );
    }
    if (!this.writer) {
      this.writer = openDatabase(this.path);
      this.writer.exec("PRAGMA busy_timeout=5000;");
    }
    this.writer.query("UPDATE sessions SET archived = ? WHERE run_id = ?").run(archived ? 1 : 0, runId);
    return this.session(runId) !== null;
  }
  /**
   * Sessions, most recent first, each with its activityRun statuses for the
   * progress dots.
   *
   * `includeArchived` omits the `archived = 0` constraint entirely rather
   * than widening it, so the default path's SQL and result set are exactly
   * what they were before this flag existed.
   */
  sessions(limit = 200, includeArchived = false) {
    const where = includeArchived || !this.hasColumn("sessions", "archived") ? "" : "WHERE COALESCE(archived, 0) = 0";
    const rows = this.db.query(
      `SELECT run_id, ${this.optionalColumn("sessions", "lifecycle")}, request,
                status, engineer, started_at, ended_at,
                total_tokens, total_cost,
                ${this.optionalColumn("sessions", "archived")},
                ${this.optionalColumn("sessions", "workspace_root")},
                ${this.optionalColumn("sessions", "branch")},
                ${this.optionalColumn("sessions", "name")},
                ${this.optionalColumn("sessions", "repository_root")}
           FROM sessions
          ${where}
          ORDER BY started_at DESC, rowid DESC
          LIMIT ?`
    ).all(clamp(limit, 1, MAX_LIMIT));
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.run_id);
    const placeholders = ids.map(() => "?").join(", ");
    const activityRunRows = this.db.query(
      `SELECT activity_run_id, run_id, seq, name, kind, owner, description, status,
                error, started_at, ended_at
           FROM activity_runs WHERE run_id IN (${placeholders}) ORDER BY seq, rowid`
    ).all(...ids);
    const envelopes = this.hasColumn("envelopes", "payload_json") ? this.db.query(
      `SELECT e.envelope_id,
                  e.run_id,
                  e.activity_run_id,
                  e.agent,
                  e.output_type,
                  e.payload_json,
                  e.valid,
                  e.created_at
             FROM envelopes AS e
            WHERE e.run_id IN (${placeholders})
            ORDER BY e.created_at, e.rowid`
    ).all(...ids) : [];
    const regressions = deriveRegressions(envelopes);
    const exhaustedEvents = this.db.query(
      `SELECT e.rowid,
                e.event_id,
                e.run_id,
                e.activity_run_id,
                e.parent_id,
                e.type,
                e.name,
                e.payload_json,
                e.tokens,
                e.started_at,
                e.ended_at
           FROM events AS e
          WHERE e.run_id IN (${placeholders})
            AND e.type = 'log'
            AND e.name = 'regression_exhausted'
          ORDER BY e.rowid`
    ).all(...ids).flatMap((row) => {
      const parsed = exhaustedEventSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
    const exhaustedReturns = deriveExhaustedReturns(
      exhaustedEvents,
      regressions,
      activityRunRows
    );
    const gateFailures = this.db.query(
      `SELECT e.rowid,
                e.event_id,
                e.run_id,
                e.activity_run_id,
                e.parent_id,
                e.type,
                e.name,
                e.payload_json,
                e.tokens,
                e.started_at,
                e.ended_at
           FROM events AS e
          WHERE e.run_id IN (${placeholders})
            AND e.type = 'gate_fail'`
    ).all(...ids).flatMap((row) => {
      const parsed = failureEventSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
    const attemptSupersessions = this.db.query(
      `SELECT e.activity_run_id,
                e.type,
                e.name,
                e.payload_json
           FROM events AS e
          WHERE e.run_id IN (${placeholders})
            AND e.type = 'log'
            AND e.name = 'attempt_superseded'`
    ).all(...ids).flatMap((row) => {
      const parsed = supersessionEventSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
    const taskEnds = this.db.query(
      `SELECT e.rowid,
                e.event_id,
                e.run_id,
                e.activity_run_id,
                e.parent_id,
                e.type,
                e.name,
                e.payload_json,
                e.tokens,
                e.started_at,
                e.ended_at
           FROM events AS e
          WHERE e.run_id IN (${placeholders})
            AND e.type = 'log'
            AND e.name = 'task_end'`
    ).all(...ids).flatMap((row) => {
      const parsed = failureEventSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
    const failedAttempts = deriveFailedAttempts(activityRunRows, [
      ...gateFailures,
      ...attemptSupersessions
    ]);
    const gatesByRun = Map.groupBy(gateFailures, (event) => event.run_id);
    const tasksByRun = Map.groupBy(taskEnds, (event) => event.run_id);
    const byRun = /* @__PURE__ */ new Map();
    for (const activityRun of activityRunRows) {
      const list = byRun.get(activityRun.run_id);
      byRun.set(
        activityRun.run_id,
        list ? [...list, activityRun] : [activityRun]
      );
    }
    const agentsByAdw = this.agentsFor(ids);
    const processes = this.runProcesses(
      rows.filter((row) => row.status === "running").map((row) => row.run_id)
    );
    return rows.map((session) => {
      const activityRuns = byRun.get(session.run_id) ?? [];
      const liveness = session.status === "running" ? runLiveness(this.alive)(processes.get(session.run_id) ?? []) : "unknown";
      const presented = presentRun({
        liveness,
        lastEventAt: liveness === "dead" ? this.lastEventAt(session.run_id) : void 0
      })({ session: withRepository(session), activityRuns });
      return {
        ...presented.session,
        workspace: this.label,
        activityRuns: [...presented.activityRuns],
        failedAttempts: activityRuns.filter((run) => failedAttempts.has(run.activity_run_id)).map((run) => run.activity_run_id),
        failedTasks: [
          ...taskBlocks(
            tasksByRun.get(session.run_id) ?? [],
            activityRuns,
            false
          ).filter(({ block }) => block.status === "fail").map(({ block }) => block),
          ...deriveGateOnlyFailedTasks([
            ...gatesByRun.get(session.run_id) ?? [],
            ...tasksByRun.get(session.run_id) ?? []
          ])
        ],
        exhaustedReturns: exhaustedReturns.filter(({ block }) => block.run_id === session.run_id).map(({ block }) => block),
        activity_run_count: activityRuns.length,
        regressions: Object.fromEntries(
          activityRuns.flatMap((activityRun) => {
            const regression = regressions.get(activityRun.activity_run_id);
            return regression ? [
              [
                activityRun.activity_run_id,
                { rejected: regression.rejected, to: regression.to }
              ]
            ] : [];
          })
        ),
        agents: agentsByAdw.get(session.run_id) ?? []
      };
    });
  }
  session(runId) {
    const row = this.db.query(
      `SELECT run_id, ${this.optionalColumn("sessions", "lifecycle")}, request,
                status, engineer, started_at, ended_at,
                total_tokens, total_cost,
                ${this.optionalColumn("sessions", "archived")},
                ${this.optionalColumn("sessions", "workspace_root")},
                ${this.optionalColumn("sessions", "branch")},
                ${this.optionalColumn("sessions", "name")},
                ${this.optionalColumn("sessions", "repository_root")}
           FROM sessions WHERE run_id = ?`
    ).get(runId);
    return row === void 0 ? null : { ...withRepository(row), workspace: this.label };
  }
  activityRuns(runId) {
    return this.db.query(
      `SELECT activity_run_id, run_id, seq, name, kind, owner, description, status,
                error, started_at, ended_at
           FROM activity_runs WHERE run_id = ? ORDER BY seq, rowid`
    ).all(runId);
  }
  agentSessions(runId) {
    return this.agentsFor([runId]).get(runId) ?? [];
  }
  /**
   * Agents per session, for a set of ids at once: the agent_sessions rows plus
   * anything that has started but not finished.
   *
   * execute-agent.ts writes the agent_sessions row only after the envelope persists, so
   * a running agent has no row there — precisely the case the live view exists
   * for. Its model, color and session_id are already on the agent_start event,
   * so a lane is labelled and colored from the moment the agent spawns.
   */
  agentsFor(runIds) {
    const byRun = /* @__PURE__ */ new Map();
    if (runIds.length === 0) return byRun;
    const placeholders = runIds.map(() => "?").join(", ");
    const append = (runId, agent) => {
      const list = byRun.get(runId);
      byRun.set(runId, list ? [...list, agent] : [agent]);
    };
    const color = this.optionalColumn("agent_sessions", "color");
    const ctxUsed = this.optionalColumn("agent_sessions", "context_tokens");
    const ctxWindow = this.optionalColumn("agent_sessions", "context_window");
    const completed = this.db.query(
      `SELECT run_id, agent, coding_agent, model, session_id, ${color},
                ${ctxUsed}, ${ctxWindow}, created_at, last_used_at
           FROM agent_sessions WHERE run_id IN (${placeholders})
          ORDER BY created_at, agent`
    ).all(...runIds);
    for (const row of completed) append(row.run_id, row);
    const started = this.db.query(
      `SELECT e.run_id, p.owner AS agent, e.payload_json, e.started_at
           FROM events e JOIN activity_runs p ON p.activity_run_id = e.activity_run_id
          WHERE e.run_id IN (${placeholders}) AND e.type = 'agent_start'
          ORDER BY e.rowid`
    ).all(...runIds);
    for (const row of started) {
      if (!row.agent) continue;
      if (byRun.get(row.run_id)?.some((a) => a.agent === row.agent)) continue;
      let payload = {};
      try {
        payload = JSON.parse(row.payload_json ?? "{}");
      } catch {
      }
      append(row.run_id, {
        run_id: row.run_id,
        agent: row.agent,
        coding_agent: null,
        model: payload.model ?? null,
        session_id: payload.session_id ?? null,
        color: payload.color ?? null,
        // Occupancy is only known once the agent's turn closes.
        context_tokens: null,
        context_window: null,
        created_at: row.started_at,
        last_used_at: row.started_at
      });
    }
    return byRun;
  }
  /**
   * Session + activityRuns + agents in one shot — L2 needs all three to draw
   * lanes. `handoff_dir` is server-computed from the filesystem rather than a
   * db column, so it is NOT this connection's to fill in: the route handler
   * attaches it.
   */
  sessionDetail(runId) {
    const session = this.session(runId);
    if (!session) return null;
    const liveness = session.status === "running" ? runLiveness(this.alive)(this.runProcesses([runId]).get(runId) ?? []) : "unknown";
    const presented = presentRun({
      liveness,
      lastEventAt: liveness === "dead" ? this.lastEventAt(runId) : void 0
    })({ session, activityRuns: this.activityRuns(runId) });
    return {
      session: presented.session,
      imported_from: this.db.query(
        `SELECT ${this.optionalColumn("sessions", "imported_from")} FROM sessions WHERE run_id = ?`
      ).get(runId)?.imported_from ?? "",
      imported_by: this.hasColumn("sessions", "imported_from") ? this.db.query(
        "SELECT s.run_id FROM sessions AS s WHERE s.imported_from = ? ORDER BY s.started_at, s.rowid"
      ).all(runId).map((row) => row.run_id) : [],
      usage: this.usage(runId),
      activityRuns: [...presented.activityRuns],
      agents: this.agentSessions(runId)
    };
  }
  /**
   * Raw tokens read and written, beside the billed headline.
   *
   * Derived from the `agent_end` payloads rather than stored, so every run
   * already in the db gets the split without a migration or a re-run.
   *
   * `total_tokens` is a SPEND number: every turn re-sends the whole
   * conversation, so an 86k conversation over 49 turns bills millions. These
   * two say what actually moved — material read for the first time, and
   * material generated. The gap between them and the headline is cached
   * re-reads, which is usually most of it.
   */
  usage(runId) {
    const rows = this.db.query(
      "SELECT payload_json FROM events WHERE run_id = ? AND type = 'agent_end'"
    ).all(runId);
    let read = 0;
    let written = 0;
    for (const row of rows) {
      if (!row.payload_json) continue;
      try {
        const u = JSON.parse(row.payload_json).usage;
        if (!u) continue;
        read += (u.input_tokens ?? 0) + (u.cache_write_tokens ?? 0);
        written += u.output_tokens ?? 0;
      } catch {
      }
    }
    return { read, written };
  }
  /**
   * The polling query. Rowid cursor, insertion order, bounded page — the same
   * mechanism serves the live tail and lazy-paged history.
   */
  events(runId, after = 0, limit = DEFAULT_LIMIT) {
    const cappedLimit = clamp(limit, 1, MAX_LIMIT);
    const events = this.db.query(
      `SELECT rowid, event_id, run_id, activity_run_id, parent_id, type, name,
                payload_json, tokens, started_at, ended_at
           FROM events
          WHERE run_id = ? AND rowid > ?
          ORDER BY rowid
          LIMIT ?`
    ).all(runId, Math.max(0, after), cappedLimit);
    return {
      events,
      // `at(-1)` rather than an assertion: the length check already proves a
      // row exists, and a non-null assertion asks a reader to re-prove it.
      cursor: events.at(-1)?.rowid ?? Math.max(0, after),
      has_more: events.length === cappedLimit
    };
  }
  envelopes(runId) {
    return this.db.query(
      `SELECT envelope_id, run_id, activity_run_id, agent, output_type, payload_json,
                valid, created_at
           FROM envelopes WHERE run_id = ? ORDER BY created_at, rowid`
    ).all(runId);
  }
  gates(runId) {
    const checks = this.optionalColumn("gate_results", "checks_json");
    return this.db.query(
      `SELECT id, run_id, activity_run_id, gate, passed, violations_json,
                ${checks}, created_at
           FROM gate_results WHERE run_id = ? ORDER BY id`
    ).all(runId);
  }
  runProcesses(runIds) {
    if (runIds.length === 0 || !this.hasColumn("processes", "pid"))
      return /* @__PURE__ */ new Map();
    const rows = z10.array(
      z10.object({
        run_id: z10.string(),
        pid: z10.number().nullable(),
        ended_at: z10.string().nullable().transform((value) => value ?? void 0)
      })
    ).parse(
      this.db.query(`select p.run_id,
  p.pid,
  p.ended_at
from processes p
where p.kind = 'run'
  and p.run_id in (${runIds.map(() => "?").join(", ")})
order by p.id`).all(...runIds)
    );
    return new Map(
      [
        ...Map.groupBy(
          rows.filter((row) => typeof row.pid === "number"),
          (row) => row.run_id
        )
      ].map(([id, processes]) => [
        id,
        processes.flatMap(
          (row) => typeof row.pid === "number" ? [{ pid: row.pid, open: row.ended_at === void 0 }] : []
        )
      ])
    );
  }
  lastEventAt(runId) {
    const row = z10.object({ started_at: z10.string().nullable() }).optional().parse(
      this.db.query(`select e.started_at
from events e
where e.run_id = ?
order by e.rowid desc
limit 1`).get(runId)
    );
    return row?.started_at ?? void 0;
  }
  sessionCount() {
    const row = this.db.query("SELECT COUNT(*) AS n FROM sessions").get();
    return row?.n ?? 0;
  }
};
function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

// packages/visualizer/server/registry.ts
var WorkspaceRegistry = class {
  order;
  open = /* @__PURE__ */ new Map();
  failures = /* @__PURE__ */ new Map();
  /**
   * How the watched set is recomputed, and the stamp that says when to.
   *
   * Without this, adding a worktree would mean restarting the server — and
   * the moment a developer adds one is the moment they are busiest, which is
   * the worst possible time to ask them to restart the thing they are
   * watching. The factory registers a tree as its first run starts, so
   * re-reading on change makes the tree appear within one poll.
   *
   * Gated on a stamp rather than re-resolving per request: resolution shells
   * out to git when sweeping is on, and doing that twice a second per client
   * would be a real cost for a file that changes a few times a week.
   */
  rescan;
  stamp;
  lastStamp;
  constructor(workspaces, live) {
    this.order = workspaces;
    this.rescan = live?.rescan;
    this.stamp = live?.stamp;
    this.lastStamp = live?.stamp() ?? 0;
  }
  /** Re-resolve when the registry file has changed since we last looked. */
  refresh() {
    if (this.rescan === void 0 || this.stamp === void 0) return;
    const now = this.stamp();
    if (now === this.lastStamp) return;
    this.lastStamp = now;
    this.order = this.rescan();
  }
  /**
   * The connection for one workspace, opened on first use and kept.
   *
   * Retried on every miss, deliberately. A worktree created this morning has
   * no database until its first run, and a registry that decided at startup
   * would keep reporting it empty for the rest of the day.
   */
  connect(workspace) {
    const existing = this.open.get(workspace.label);
    if (existing) {
      if (existsSync5(existing.path)) return existing;
      existing.close();
      this.open.delete(workspace.label);
      this.failures.set(workspace.label, "workspace is gone");
      return void 0;
    }
    try {
      const db = new PiCrustDb(workspace.dbPath, workspace.label);
      this.open.set(workspace.label, db);
      this.failures.delete(workspace.label);
      return db;
    } catch (error) {
      this.failures.set(
        workspace.label,
        error instanceof Error ? error.message.split("\n")[0] ?? "unreadable" : "unreadable"
      );
      return void 0;
    }
  }
  /** Every watched tree, in the order it was given, reachable or not. */
  states() {
    this.refresh();
    return this.order.map((workspace) => {
      const db = this.connect(workspace);
      return {
        label: workspace.label,
        root: workspace.root,
        dbPath: workspace.dbPath,
        db,
        error: db === void 0 ? this.failures.get(workspace.label) : void 0
      };
    });
  }
  /** Only the trees that can currently be read. */
  live() {
    return this.states().map((state) => state.db).filter((db) => db !== void 0);
  }
  /** The one workspace a label names, or nothing when it names none. */
  byLabel(label) {
    this.refresh();
    const match = this.order.find((workspace) => workspace.label === label);
    return match === void 0 ? void 0 : this.connect(match);
  }
  /**
   * The workspace holding a run, for a request that gives only the run id.
   *
   * Every link minted from now on carries its workspace, so this is the path
   * for links that predate it and for anything a developer typed. Run ids are
   * generated per tree, so two trees could in principle mint the same one;
   * first match wins, which is the only answer available and is why new links
   * are addressed by both.
   */
  owning(runId) {
    return this.live().find((db) => db.session(runId) !== null);
  }
  /**
   * One workspace when named, otherwise whichever holds the run.
   *
   * The single place that resolves a request to a database, so a route can
   * take `?workspace=` without each one re-deciding what an absent value
   * means.
   */
  resolve(runId, label) {
    if (label === void 0 || label === "") return this.owning(runId);
    const named = this.byLabel(label);
    return named?.session(runId) === null ? void 0 : named;
  }
  /**
   * Sessions from every reachable tree, newest first.
   *
   * The limit applies to the merged list, not to each tree, so five busy
   * worktrees cannot push a sixth tree's only run off the end by weight of
   * numbers alone — each contributes its own newest `limit` and the merge
   * keeps the newest overall.
   */
  sessions(limit = 200, includeArchived = false) {
    return this.live().flatMap((db) => db.sessions(limit, includeArchived)).toSorted(compareStarted).slice(0, limit);
  }
  /** Total across reachable trees, for the health line. */
  sessionCount() {
    return this.live().reduce((total, db) => total + db.sessionCount(), 0);
  }
  close() {
    for (const db of this.open.values()) db.close();
    this.open.clear();
  }
};
var compareStarted = (left, right) => {
  const byTime = (right.started_at ?? "").localeCompare(left.started_at ?? "");
  return byTime === 0 ? left.run_id.localeCompare(right.run_id) : byTime;
};

// packages/visualizer/server/serve-routes.ts
import { createServer } from "node:http";
import { buffer } from "node:stream/consumers";
var routeParams = (pattern, pathname) => {
  const expected = pattern.split("/");
  const actual = pathname.split("/");
  if (pattern.endsWith("/*")) {
    const prefix = expected.slice(0, -1);
    if (actual.length < expected.length) return void 0;
    return routeParams(
      prefix.join("/"),
      actual.slice(0, prefix.length).join("/")
    );
  }
  if (expected.length !== actual.length) return void 0;
  const parts = expected.map((segment, index) => {
    const value = actual[index] ?? "";
    if (segment.startsWith(":"))
      return value === "" ? void 0 : [segment.slice(1), decodeURIComponent(value)];
    return segment === value ? [] : void 0;
  });
  return parts.some((part) => part === void 0) ? void 0 : Object.fromEntries(
    parts.filter(
      (part) => part !== void 0 && part.length === 2
    )
  );
};
var matchRoute = (routes, method, pathname) => {
  const path = pathname.split("?")[0] ?? "";
  const matches = Object.entries(routes).flatMap(([pattern, route]) => {
    const params = routeParams(pattern, path);
    const handler = typeof route === "function" ? route : route[method];
    return params !== void 0 && handler !== void 0 ? [{ handler, params }] : [];
  });
  return matches[0];
};
var serveRoutes = async (options2) => {
  const server2 = createServer(async (incoming, outgoing) => {
    try {
      const incomingBody = await buffer(incoming);
      const method = incoming.method ?? "GET";
      const headers = new Headers();
      Object.entries(incoming.headers).forEach(([name, value]) => {
        if (value !== void 0)
          headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      });
      const request = new Request(
        `http://${incoming.headers.host ?? "localhost"}${incoming.url ?? "/"}`,
        {
          method,
          headers,
          ...method === "GET" || method === "HEAD" ? {} : { body: incomingBody }
        }
      );
      const matched = matchRoute(
        options2.routes,
        method,
        new URL(request.url).pathname
      );
      const response = matched === void 0 ? await options2.fallback(request) : await matched.handler(
        // biome-ignore lint/plugin/no-object-mutation: this boundary owns the freshly constructed Request; spreading it would lose its Web API internal slots
        Object.assign(request, { params: matched.params })
      );
      const body = Buffer.from(await response.arrayBuffer());
      outgoing.statusCode = response.status;
      response.headers.forEach((value, name) => {
        outgoing.setHeader(name, value);
      });
      outgoing.setHeader("content-length", body.length);
      outgoing.end(method === "HEAD" ? void 0 : body);
    } catch (error) {
      void error;
      outgoing.statusCode = 500;
      outgoing.end("Internal Server Error");
    }
  });
  await new Promise((resolve7, reject) => {
    server2.once("error", reject);
    server2.listen(options2.port, options2.hostname, resolve7);
  });
  const address = server2.address();
  if (address === null || typeof address === "string")
    throw new Error("HTTP server has no port");
  return {
    port: address.port,
    stop: () => new Promise((resolve7, reject) => {
      server2.close((error) => error ? reject(error) : resolve7());
      server2.closeIdleConnections();
    })
  };
};

// packages/visualizer/server/static-file.ts
import { readFileSync as readFileSync3 } from "node:fs";
import { extname as extname2 } from "node:path";
var CONTENT_TYPES = {
  ".html": "text/html;charset=utf-8",
  ".js": "text/javascript;charset=utf-8",
  ".css": "text/css;charset=utf-8",
  ".json": "application/json;charset=utf-8",
  ".map": "application/json;charset=utf-8",
  ".txt": "text/plain;charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};
var contentTypeOf = (path) => CONTENT_TYPES[extname2(path)] ?? "application/octet-stream";
var fileResponse = (path, headers = {}) => {
  const result = new Headers({ "content-type": contentTypeOf(path) });
  Object.entries(headers).forEach(([name, value]) => {
    result.set(name, value);
  });
  return new Response(readFileSync3(path), { headers: result });
};

// packages/visualizer/server/themes.ts
import { parse } from "smol-toml";
import { existsSync as existsSync6, readFileSync as readFileSync4, statSync as statSync3 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { join as join6, resolve as resolve4, sep } from "node:path";
import { z as z11 } from "zod";
var BUILTIN_THEMES = [
  { name: "auto", label: "Match the system", builtin: true, css: "" },
  { name: "light", label: "Light", builtin: true, css: "" },
  { name: "dark", label: "Dark", builtin: true, css: "" },
  { name: "dracula", label: "Dracula", builtin: true, css: "" },
  { name: "high-contrast", label: "High contrast", builtin: true, css: "" }
];
var table = (value) => {
  const parsed = z11.record(z11.string(), z11.unknown()).safeParse(value);
  return parsed.success ? parsed.data : {};
};
var machineThemes = (env = process.env) => {
  const directory = resolve4(
    env.CRUST_MACHINE_CONFIG?.trim() || join6(env.HOME ?? homedir3(), ".pi-crust", "config")
  );
  const file = join6(directory, "crust.config.toml");
  if (!existsSync6(file)) return { themes: BUILTIN_THEMES, problem: "" };
  const document = safeParseSettlement(() => parse(readFileSync4(file, "utf8")));
  if (document.status === "error")
    return {
      themes: BUILTIN_THEMES,
      problem: `${file}: ${String(document.error)}`
    };
  const entries = Object.entries(table(table(document.data).themes)).map(
    ([name, value]) => {
      const entry = table(value);
      if (BUILTIN_THEMES.some((theme) => theme.name === name))
        return { problem: `${name}: built-in theme cannot be replaced` };
      if (typeof entry.stylesheet !== "string" || entry.stylesheet.trim() === "")
        return { problem: `${name}: stylesheet is required` };
      const path = resolve4(directory, entry.stylesheet);
      if (!path.startsWith(directory + sep))
        return { problem: `${name}: stylesheet is outside ${directory}` };
      if (!existsSync6(path))
        return { problem: `${name}: stylesheet is missing` };
      const stylesheet = safeParseSettlement(() => {
        if (!statSync3(path).isFile())
          return { problem: `${name}: stylesheet is not a regular file` };
        return {
          theme: {
            name,
            label: typeof entry.label === "string" && entry.label.trim() !== "" ? entry.label : name,
            builtin: false,
            css: readFileSync4(path, "utf8")
          }
        };
      });
      return stylesheet.status === "ok" ? stylesheet.data : { problem: `${name}: ${String(stylesheet.error)}` };
    }
  );
  return {
    themes: [
      ...BUILTIN_THEMES,
      ...entries.flatMap(
        (entry) => entry.theme === void 0 ? [] : [entry.theme]
      )
    ],
    problem: entries.flatMap((entry) => entry.problem === void 0 ? [] : [entry.problem]).join("; ")
  };
};

// packages/visualizer/server/ui-listener.ts
var uiListenerFromEnv = (env) => {
  const host = env.CRUST_UI_HOST?.trim();
  if (!host) return void 0;
  const raw = env.CRUST_FE_PORT ?? "";
  const port = Number(raw);
  return {
    host,
    port: /^\d+$/.test(raw) && Number.isInteger(port) && port <= 65535 ? port : 4601
  };
};
var uiAddresses = (host, port, interfaces) => {
  if (host === "127.0.0.1") return [`http://localhost:${port}`];
  if (host === "0.0.0.0")
    return [
      `http://localhost:${port}`,
      ...Object.values(interfaces).flatMap(
        (entries) => (entries ?? []).filter((entry) => entry.family === "IPv4" && !entry.internal).map((entry) => `http://${entry.address}:${port}`)
      )
    ];
  return [`http://${host.includes(":") ? `[${host}]` : host}:${port}`];
};

// packages/visualizer/server/workspaces.ts
import { execFileSync } from "node:child_process";
import { existsSync as existsSync7, realpathSync as realpathSync2, statSync as statSync4 } from "node:fs";
import { dirname as dirname5, isAbsolute as isAbsolute2, join as join7, relative, resolve as resolve5, sep as sep2 } from "node:path";
var slugify = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "workspace";
var workspaceRootOf = (dbPath) => resolve5(dirname5(dbPath), "..", "..");
var asDbPath = (raw) => {
  const absolute = isAbsolute2(raw) ? raw : resolve5(process.cwd(), raw);
  const isDirectory = existsSync7(absolute) && statSync4(absolute).isDirectory();
  return isDirectory ? join7(absolute, DEFAULT_DB_RELATIVE) : absolute;
};
var parseSpec = (spec) => {
  const trimmed = spec.trim();
  if (trimmed === "") return void 0;
  const split = trimmed.indexOf("=");
  const named = split > 0;
  const raw = named ? trimmed.slice(split + 1) : trimmed;
  const dbPath = asDbPath(raw);
  const absoluteRaw = isAbsolute2(raw) ? raw : resolve5(process.cwd(), raw);
  const root = existsSync7(absoluteRaw) && statSync4(absoluteRaw).isDirectory() ? absoluteRaw : workspaceRootOf(dbPath);
  const label = named ? slugify(trimmed.slice(0, split)) : slugify(root.split(sep2).at(-1) ?? "");
  return { label, dbPath, root };
};
var realOrRaw = (path) => {
  try {
    return realpathSync2(path);
  } catch {
    return path;
  }
};
var dedupe = (found) => {
  const byPath = /* @__PURE__ */ new Map();
  const taken = /* @__PURE__ */ new Set();
  for (const workspace of found) {
    const real = realOrRaw(workspace.dbPath);
    if (byPath.has(real)) continue;
    const label = taken.has(workspace.label) ? uniqueLabel(workspace.label, taken) : workspace.label;
    taken.add(label);
    byPath.set(real, { label, dbPath: workspace.dbPath, root: workspace.root });
  }
  return [...byPath.values()];
};
var uniqueLabel = (base, taken) => {
  const next = (n) => taken.has(`${base}-${n}`) ? next(n + 1) : `${base}-${n}`;
  return next(2);
};
var worktreePaths = (root) => {
  try {
    const output = execFileSync("git", ["worktree", "list", "--porcelain"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return output.split("\n").filter((line) => line.startsWith("worktree ")).map((line) => line.slice("worktree ".length).trim()).filter((line) => line !== "");
  } catch {
    return [];
  }
};
var discover = (dbPath) => {
  const root = gitRoot(workspaceRootOf(dbPath));
  if (root === void 0) return [];
  const offset = relative(root, dbPath);
  if (offset.startsWith("..")) return [];
  return worktreePaths(root).map((tree) => ({ tree, dbPath: join7(tree, offset) })).filter(({ dbPath: dbPath2 }) => existsSync7(dbPath2)).map(({ tree, dbPath: dbPath2 }) => ({
    label: slugify(tree.split(sep2).at(-1) ?? ""),
    dbPath: dbPath2,
    root: tree
  }));
};
var gitRoot = (from) => {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: from,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return void 0;
  }
};
var resolveWorkspaces = (argv = process.argv, env = process.env) => {
  const fallback = resolveDbPath([...argv], env);
  const explicit = [
    ...flagValues(argv, "--workspace"),
    ...commaSpecs(env.CRUST_WORKSPACES)
  ].map(parseSpec).filter((workspace) => workspace !== void 0);
  if (explicit.length > 0) return dedupe(explicit);
  const everywhere = argv.includes("--all-worktrees") || (env.CRUST_ALL_WORKTREES ?? "").trim() !== "";
  const swept = everywhere ? discover(fallback) : [];
  const here = parseSpec(fallback);
  return dedupe([...here === void 0 ? [] : [here], ...swept]);
};
var commaSpecs = (value) => (value ?? "").split(",").filter((part) => part.trim() !== "");
var flagValues = (argv, flag) => argv.flatMap(
  (arg, index) => arg === flag && argv[index + 1] !== void 0 ? [argv[index + 1]] : arg.startsWith(`${flag}=`) ? [arg.slice(flag.length + 1)] : []
);

// packages/visualizer/server/index.ts
var PORT = Number(process.env.CRUST_BE_PORT ?? 4600);
var POLL_MS = pollMsFromEnv();
var REDACT_PATHS = redactPathsFromEnv();
var HOME_DIR = homeDirFromEnv();
var DIST_DIR = resolve6(import.meta.dirname, "..", "dist");
var say = (line) => {
  process.stdout.write(`${line}
`);
};
var warn = (line) => {
  process.stderr.write(`${line}
`);
};
var registry = new WorkspaceRegistry(resolveWorkspaces());
var initial = registry.states();
if (initial.every((state) => state.db === void 0)) {
  for (const state of initial) {
    warn(`[crust] ${state.label}: ${state.error ?? "unreadable"}`);
  }
  process.exit(1);
}
function json2(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}
function notFound(message) {
  return json2({ error: message }, 404);
}
function safely(handler) {
  return async (req) => {
    try {
      return await handler(req);
    } catch (error) {
      warn(
        `[crust] ${req.method} ${new URL(req.url).pathname}: ${String(error)}`
      );
      return json2({ error: error.message }, 500);
    }
  };
}
var SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;
function isSafeSegment(value) {
  return SAFE_SEGMENT.test(value) && value !== "." && value !== "..";
}
function param(req, key) {
  return decodeURIComponent(
    req.params[key] ?? ""
  );
}
function workspaceQuery(req) {
  const raw = new URL(req.url).searchParams.get("workspace");
  return raw === null || raw.trim() === "" ? void 0 : raw.trim();
}
function forRun(req, runId) {
  return registry.resolve(runId, workspaceQuery(req));
}
function intQuery(req, key, fallback) {
  const raw = new URL(req.url).searchParams.get(key);
  if (raw === null || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function boolQuery(req, key) {
  const raw = new URL(req.url).searchParams.get(key);
  return raw === "1" || raw === "true";
}
function listHandoff(dir) {
  if (!existsSync8(dir)) return [];
  const walk = (current, prefix) => readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
    const full = join8(current, entry.name);
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) return walk(full, path);
    if (!entry.isFile()) return [];
    return [
      {
        path: `context_handoff/${path}`,
        bytes: statSync5(full).size,
        modified_at: statSync5(full).mtime.toISOString(),
        title: firstHeading(full)
      }
    ];
  });
  return walk(dir, "");
}
var firstHeading = (file) => {
  try {
    const head = readFileSync5(file, "utf8").slice(0, 1024);
    const match = /^#\s+(.+)$/m.exec(head);
    return match?.[1]?.trim() ?? "";
  } catch (cause) {
    void cause;
    return "";
  }
};
function describeWorkspaces() {
  return registry.states().map((state) => ({
    label: state.label,
    root: state.root,
    db: state.dbPath,
    available: state.db !== void 0,
    ...state.error === void 0 ? {} : { error: state.error },
    sessions: state.db?.sessionCount() ?? 0
  }));
}
function soleWorkspace() {
  const available = registry.states().filter((state) => state.db !== void 0);
  return available.length === 1 ? available[0]?.db : void 0;
}
function serveStatic(req) {
  const { pathname } = new URL(req.url);
  if (!existsSync8(DIST_DIR)) {
    return new Response(
      `pi-crust visualizer API is running on :${PORT}.

No ./dist build found. Run "bun run dev" for the Vite dev server (it proxies /api here), or "bun run build" to serve the UI from this process.
`,
      { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } }
    );
  }
  const candidate = resolve6(join8(DIST_DIR, pathname));
  if (candidate === DIST_DIR || candidate.startsWith(`${DIST_DIR}/`)) {
    if (existsSync8(candidate) && statSync5(candidate).isFile()) {
      return fileResponse(candidate);
    }
  }
  const indexHtml = join8(DIST_DIR, "index.html");
  if (existsSync8(indexHtml)) {
    return fileResponse(indexHtml, {
      "content-type": "text/html; charset=utf-8"
    });
  }
  return notFound("not found");
}
var listener = uiListenerFromEnv(process.env);
var options = {
  port: PORT,
  hostname: listener?.host,
  routes: {
    "/api/health": safely(() => {
      const states = registry.states();
      const first = states.find((state) => state.db !== void 0);
      return json2({
        ok: true,
        db: first?.dbPath ?? "",
        journal_mode: first?.db?.journalMode ?? "unknown",
        sessions: registry.sessionCount(),
        poll_ms: POLL_MS,
        redact_paths: REDACT_PATHS,
        home_dir: HOME_DIR,
        workspaces: describeWorkspaces()
      });
    }),
    /** Every watched tree, including the ones that cannot currently be read. */
    "/api/workspaces": safely(() => json2(describeWorkspaces())),
    "/api/workspaces/:label/colors": {
      GET: safely(async (req) => {
        const label = param(req, "label");
        const db = registry.byLabel(label);
        if (db === void 0) return notFound(`no workspace ${label}`);
        const runId = new URL(req.url).searchParams.get("run")?.trim() ?? "";
        if (runId === "") return json2({ error: RUN_REQUIRED }, 400);
        const session = db.session(runId);
        if (!session) return notFound(`no session ${runId}`);
        const place = colorDirectory(
          (path) => statSync5(path, { throwIfNoEntry: false })?.isDirectory() ?? false
        )({
          recorded: [
            session.repository_root,
            session.workspace_root ?? void 0
          ],
          workspace: registry.states().find((state) => state.label === label)?.root,
          store: dirname6(db.path)
        });
        return json2(
          await currentColors({ env: process.env, spawnChild: spawn2 })(place)
        );
      })
    },
    "/api/themes": safely(() => json2(machineThemes())),
    "/api/sessions": safely((req) => {
      const label = workspaceQuery(req);
      const limit = intQuery(req, "limit", 200);
      const includeArchived = boolQuery(req, "include_archived");
      const named = label === void 0 ? void 0 : registry.byLabel(label);
      if (label !== void 0 && named === void 0) {
        return notFound(`no workspace ${label}`);
      }
      return json2(
        named === void 0 ? registry.sessions(limit, includeArchived) : named.sessions(limit, includeArchived)
      );
    }),
    "/api/sessions/:run_id": safely((req) => {
      const runId = param(req, "run_id");
      const owner = forRun(req, runId);
      const detail = owner?.sessionDetail(runId);
      if (detail && owner) {
        return json2({
          ...detail,
          handoff_dir: resolve6(handoffDirFor(sessionDir(owner.path, runId)))
        });
      }
      const failure = owner && startupFailure(owner.path, runId);
      return notFound(
        failure ? `run ${runId} did not start:
${failure}` : `no session ${runId}`
      );
    }),
    /*
     * ── Writes ───────────────────────────────────────────────────────────
     * Every one of these is behind CRUST_TOKEN, unconditionally. They steer
     * live agents, answer gates on a person's behalf, and start runs that
     * spend money; "it came from localhost" is not an identity.
     */
    // Say something to an agent that is working right now. The message lands
    // in the run's inbox and the running activityRun delivers it to pi as a steer,
    // a follow-up, or an abort.
    "/api/sessions/:run_id/messages": {
      POST: safely(async (req) => {
        const refusal = refuseUnlessAuthorised(req);
        if (refusal) return refusal;
        const runId = param(req, "run_id");
        if (!isSafeSegment(runId)) {
          return json2({ error: "invalid run_id" }, 400);
        }
        const body = await req.json().catch(() => ({}));
        if (!isInboxKind(body.kind)) {
          return json2(
            {
              error: "kind must be steer, follow_up or abort"
            },
            400
          );
        }
        if (body.message !== void 0 && typeof body.message !== "string")
          return json2({ error: "message must be a string" }, 400);
        const message = typeof body.message === "string" ? body.message : "";
        const from = "the web app";
        const owner = forRun(req, runId);
        if (!owner) return notFound(`no session ${runId}`);
        const cwd = runWorkingTree(
          owner.session(runId)?.workspace_root ?? void 0,
          sessionDir(owner.path, runId)
        );
        if (cwd === void 0)
          return json2({ error: NO_WORKING_TREE(runId) }, 503);
        if (body.kind === "abort")
          return json2(await abortRun(liveAbortPorts(owner))(runId, from));
        const result = await runCrust(owner.path, cwd, [
          "message",
          runId,
          "--kind",
          body.kind === "follow_up" ? "follow-up" : "steer",
          "--",
          message
        ]);
        return result.ok ? json2({ run_id: runId, output: result.output }) : json2(
          { error: result.output },
          result.output === NO_RUNTIME ? 503 : 409
        );
      })
    },
    // Commands own the decision rules and record only accepted decisions.
    "/api/sessions/:run_id/decision": {
      POST: safely(async (req) => {
        const refusal = refuseUnlessAuthorised(req);
        if (refusal) return refusal;
        const runId = param(req, "run_id");
        if (!isSafeSegment(runId)) {
          return json2({ error: "invalid run_id" }, 400);
        }
        const body = await req.json().catch(() => ({}));
        const action = body.action;
        if (action !== "approve" && action !== "end" && action !== "answer" && action !== "reject") {
          return json2(
            {
              error: "action must be approve, answer, reject or end"
            },
            400
          );
        }
        if (body.text !== void 0 && typeof body.text !== "string")
          return json2({ error: "text must be a string" }, 400);
        const text = typeof body.text === "string" ? body.text : "";
        const owner = forRun(req, runId);
        if (!owner) return notFound(`no session ${runId}`);
        const cwd = runWorkingTree(
          owner.session(runId)?.workspace_root ?? void 0,
          sessionDir(owner.path, runId)
        );
        if (cwd === void 0)
          return json2({ error: NO_WORKING_TREE(runId) }, 503);
        const result = await runCrust(owner.path, cwd, [
          "resume",
          runId,
          "--decision",
          action,
          "--detach",
          ...text === "" ? [] : ["--", text]
        ]);
        return result.ok ? json2({ run_id: runId, output: result.output }) : json2(
          { error: result.output },
          result.output === NO_RUNTIME ? 503 : 409
        );
      })
    },
    /*
     * Pick a FINISHED run back up, where nothing is being answered.
     *
     * Separate from `/decision`, which records approve, answer or end
     * against a gate and resumes as a consequence. A run that failed has no
     * gate waiting and no decision to record — the developer fixed what
     * broke it and wants it continued — and posting a decision to say so
     * would write a gate answer nobody gave.
     *
     * Needed because a consult does not move a run. An `amend` rewrites a
     * document and opens no Activity Run by design, so after correcting the
     * thing that failed there was no way forward from this UI at all.
     */
    "/api/sessions/:run_id/resume": {
      POST: safely(async (req) => {
        const refusal = refuseUnlessAuthorised(req);
        if (refusal) return refusal;
        const runId = param(req, "run_id");
        if (!isSafeSegment(runId)) {
          return json2({ error: "invalid run_id" }, 400);
        }
        const body = await req.json().catch(() => ({}));
        if (body.note !== void 0 && typeof body.note !== "string") {
          return json2(
            { error: "note must be a string" },
            400
          );
        }
        const note = typeof body.note === "string" ? body.note : "";
        const owner = forRun(req, runId);
        if (!owner) return notFound(`no session ${runId}`);
        const cwd = runWorkingTree(
          owner.session(runId)?.workspace_root ?? void 0,
          sessionDir(owner.path, runId)
        );
        if (cwd === void 0)
          return json2({ error: NO_WORKING_TREE(runId) }, 503);
        const result = await runCrust(owner.path, cwd, [
          "resume",
          runId,
          "--detach",
          ...note === "" ? [] : ["--", note]
        ]);
        return result.ok ? json2({ run_id: runId, output: result.output }) : json2(
          { error: result.output },
          result.output === NO_RUNTIME ? 503 : 409
        );
      })
    },
    // Start a lifecycle. The heaviest thing this server can do, so it is the
    // one that most needs the token in front of it.
    "/api/runs": {
      POST: safely(async (req) => {
        const refusal = refuseUnlessAuthorised(req);
        if (refusal) return refusal;
        const body = await req.json().catch(() => ({}));
        const cwd = body.workspace_root;
        if (typeof cwd !== "string" || !isAbsolute3(cwd) || !existsSync8(cwd) || !statSync5(cwd).isDirectory())
          return json2(
            {
              error: "workspace_root is required: the absolute path of the working tree to run in"
            },
            400
          );
        const lifecycle = typeof body.lifecycle === "string" ? body.lifecycle : "";
        const prompt = typeof body.prompt === "string" ? body.prompt : "";
        if (!isSafeSegment(lifecycle) || prompt.trim() === "") {
          return json2(
            { error: "lifecycle and prompt are required" },
            400
          );
        }
        const args = Array.isArray(body.args) ? body.args.filter((arg) => typeof arg === "string") : [];
        const requested = typeof body.workspace === "string" ? body.workspace : "";
        const target = requested === "" ? soleWorkspace() : registry.byLabel(requested);
        if (!target) {
          return json2(
            {
              error: requested === "" ? "name the workspace to run in: several are being watched" : `no workspace ${requested}`
            },
            400
          );
        }
        const started = startRun(target.path, cwd, lifecycle, prompt, args);
        return started.run_id === "" ? json2({ error: started.reason ?? "" }, 503) : json2(started);
      })
    },
    // Archiving is review triage — it belongs to the reader, not to the run —
    // so it never touches anything a tracer wrote. It is still a write.
    /*
     * Ask a finished Activity Run a question, or have it amend its own document.
     *
     * Behind the token like every write: `amend` rewrites a document, and
     * even `ask` spends money on a model.
     */
    "/api/sessions/:run_id/activities/:activity/consult": {
      POST: safely(async (req) => {
        const refusal = refuseUnlessAuthorised(req);
        if (refusal) return refusal;
        const runId = param(req, "run_id");
        const activity = param(req, "activity");
        if (!(isSafeSegment(runId) && isSafeSegment(activity))) {
          return json2(
            { error: "invalid run_id or activity" },
            400
          );
        }
        const body = await req.json().catch(() => ({}));
        const mode = body.mode === "amend" ? "amend" : "ask";
        const question = typeof body.question === "string" ? body.question : "";
        if (question.trim() === "") {
          return json2(
            { error: "a consult needs a question" },
            400
          );
        }
        const owner = forRun(req, runId);
        if (!owner) return notFound(`no session ${runId}`);
        const cwd = runWorkingTree(
          owner.session(runId)?.workspace_root ?? void 0,
          sessionDir(owner.path, runId)
        );
        if (cwd === void 0)
          return json2({ error: NO_WORKING_TREE(runId) }, 503);
        const started = startConsult(
          owner.path,
          cwd,
          runId,
          activity,
          mode,
          question
        );
        return started.started ? json2({ run_id: runId, activity, mode, ...started }) : json2({ error: started.reason ?? "" }, 503);
      })
    },
    "/api/sessions/:run_id/archive": {
      POST: safely(async (req) => {
        const refusal = refuseUnlessAuthorised(req);
        if (refusal) return refusal;
        const runId = param(req, "run_id");
        if (!isSafeSegment(runId)) {
          return json2({ error: "invalid run_id" }, 400);
        }
        const body = await req.json().catch(() => ({}));
        const archived = body.archived === void 0 ? true : Boolean(body.archived);
        const owner = forRun(req, runId);
        if (!owner) return notFound(`no session ${runId}`);
        return owner.setArchived(runId, archived) ? json2({ run_id: runId, archived }) : notFound(`no session ${runId}`);
      })
    },
    "/api/sessions/:run_id/events": safely((req) => {
      const runId = param(req, "run_id");
      const owner = forRun(req, runId);
      if (!owner) return notFound(`no session ${runId}`);
      return json2(
        owner.events(
          runId,
          intQuery(req, "after", 0),
          intQuery(req, "limit", 500)
        )
      );
    }),
    "/api/sessions/:run_id/envelopes": safely((req) => {
      const runId = param(req, "run_id");
      const owner = forRun(req, runId);
      return owner ? json2(owner.envelopes(runId)) : notFound(`no session ${runId}`);
    }),
    "/api/sessions/:run_id/gates": safely((req) => {
      const runId = param(req, "run_id");
      const owner = forRun(req, runId);
      return owner ? json2(owner.gates(runId)) : notFound(`no session ${runId}`);
    }),
    /*
     * What the gate is actually asking.
     *
     * The gate writes its question to the session's handoff directory and the
     * terminal prints the path. A person reading the run in a browser got the
     * buttons to answer with and no sight of the question — which is asking
     * somebody to approve something they cannot read.
     */
    "/api/sessions/:run_id/decision-request": safely((req) => {
      const runId = param(req, "run_id");
      if (!isSafeSegment(runId)) {
        return json2({ error: "invalid run_id" }, 400);
      }
      const db = forRun(req, runId);
      if (!db) return notFound(`no session ${runId}`);
      const dir = resolve6(handoffDirFor(sessionDir(db.path, runId)));
      const file = join8(dir, "decision-request.md");
      if (!existsSync8(file)) {
        return json2({ present: false });
      }
      return json2({
        present: true,
        markdown: readFileSync5(file, "utf8")
      });
    }),
    /*
     * The documents a run actually wrote, and their contents.
     *
     * The listing exists because `artifacts` on an envelope is self-reported:
     * it is the only source for a file written outside the session, and the
     * only one that knows what a file MEANS, but nothing checks it. The disk
     * cannot be wrong about what is there.
     *
     * Contents are served so a reader can open a document without leaving the
     * page. Text only, and only from inside the handoff directory.
     */
    "/api/sessions/:run_id/handoff": safely((req) => {
      const runId = param(req, "run_id");
      if (!isSafeSegment(runId)) {
        return json2({ error: "invalid run_id" }, 400);
      }
      const db = forRun(req, runId);
      if (!db) return notFound(`no session ${runId}`);
      const dir = resolve6(handoffDirFor(sessionDir(db.path, runId)));
      return json2(listHandoff(dir));
    }),
    "/api/sessions/:run_id/handoff/*": safely((req) => {
      const runId = param(req, "run_id");
      const relative2 = decodeURIComponent(
        new URL(req.url).pathname.split("/handoff/")[1] ?? ""
      );
      if (!isSafeSegment(runId)) {
        return json2({ error: "invalid run_id" }, 400);
      }
      const db = forRun(req, runId);
      if (!db) return notFound(`no session ${runId}`);
      const dir = resolve6(handoffDirFor(sessionDir(db.path, runId)));
      const file = resolve6(dir, relative2);
      if (!file.startsWith(dir + sep3)) {
        return json2({ error: "invalid path" }, 400);
      }
      if (!existsSync8(file)) return notFound(`no file ${relative2}`);
      return new Response(readFileSync5(file, "utf8"), {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store"
        }
      });
    }),
    // The exact prompts an agent was sent, read from the session dir. Files are
    // the raw record; the db has no copy of them.
    "/api/sessions/:run_id/agents/:agent/prompts": safely((req) => {
      const runId = param(req, "run_id");
      const agent = param(req, "agent");
      if (!(isSafeSegment(runId) && isSafeSegment(agent))) {
        return json2(
          { error: "invalid run_id or agent" },
          400
        );
      }
      const db = forRun(req, runId);
      if (!db) return notFound(`no session ${runId}`);
      const dir = resolve6(sessionDir(db.path, runId), agent, "prompts");
      if (dir !== db.sessionsDir && !dir.startsWith(db.sessionsDir + sep3)) {
        return json2({ error: "invalid path" }, 400);
      }
      const read = (name) => {
        const file = join8(dir, `${name}.md`);
        return existsSync8(file) ? readFileSync5(file, "utf8") : null;
      };
      return json2({
        system: read("system"),
        user: read("user")
      });
    })
  },
  fallback(req) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith("/api/")) return notFound(`no route ${pathname}`);
    return serveStatic(req);
  }
};
var server = await serveRoutes(options);
var uiServer = listener === void 0 ? void 0 : await serveRoutes({
  ...options,
  port: listener.port
}).catch(async (error) => {
  await server.stop();
  registry.close();
  throw error;
});
say(
  `[crust] visualizer api  ${listener === void 0 ? `http://localhost:${server.port}` : uiAddresses(listener.host, server.port, networkInterfaces())[0]}`
);
if (listener !== void 0 && uiServer !== void 0) {
  uiAddresses(listener.host, uiServer.port, networkInterfaces()).forEach(
    (address) => {
      say(`[crust] visualizer ui   ${address}`);
    }
  );
}
for (const state of registry.states()) {
  say(
    state.db ? `[crust] workspace       ${state.label}  ${state.dbPath}  [journal_mode=${state.db.journalMode}]` : `[crust] workspace       ${state.label}  unavailable \u2014 ${state.error ?? "unreadable"}`
  );
}
say(
  existsSync8(DIST_DIR) ? `[crust] serving ui from  ${DIST_DIR}` : `[crust] no ./dist \u2014 use "bun run dev" for the Vite dev server on :4601`
);
process.on("SIGINT", () => {
  registry.close();
  process.exit(0);
});
export {
  server,
  uiServer
};
