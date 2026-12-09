export type TCrustCommand = Readonly<{ name: string; summary: string }>
export const CRUST_COMMANDS: readonly TCrustCommand[] = [
  {
    name: 'help',
    summary: 'every recipe, every flag, and what this repo can run',
  },
  {
    name: 'default',
    summary: 'list every crust recipe',
  },
  {
    name: 'init',
    summary: 'set pi-crust up in this repository',
  },
  {
    name: 'demo',
    summary: 'start here: two cheap read-only runs, end to end',
  },
  {
    name: 'list',
    summary:
      'what this repository offers, read from its own configuration (the catalogue alone; help adds the recipes)',
  },
  {
    name: 'config',
    summary:
      'effective TOML settings, entry models and prompt directories, with their layer and file sources',
  },
  {
    name: 'doctor',
    summary:
      'what state this machine and repository are in: version, setup, configuration validity and the trace database location; changes nothing',
  },
  {
    name: 'please',
    summary: 'build the command by answering questions',
  },
  {
    name: 'run',
    summary: 'run a Lifecycle, or any chain of Activities',
  },
  {
    name: 'gh-issue',
    summary:
      'run the gh-issue Lifecycle; the same run as crust run "<prompt>" --lifecycle gh-issue',
  },
  {
    name: 'ship',
    summary:
      'run the ship Lifecycle; the same run as crust run "<prompt>" --lifecycle ship',
  },
  {
    name: 'ship-plan',
    summary:
      'run the ship-plan Lifecycle; the same run as crust run "<prompt>" --lifecycle ship-plan',
  },
  {
    name: 'ship-outcome',
    summary:
      'run the ship-outcome Lifecycle; the same run as crust run "<prompt>" --lifecycle ship-outcome',
  },
  {
    name: 'operator',
    summary: 'let it choose the chain and run it',
  },
  {
    name: 'triage',
    summary: 'recommend a lifecycle instead of running it',
  },
  {
    name: 'verify',
    summary: 'run the change tasks over what you changed',
  },
  {
    name: 'resume',
    summary:
      'pick a stopped run back up — the text is a standing note every later activity reads, or the text of a decision on a waiting run; reject sends the activity the run stopped at back to revise',
  },
  {
    name: 'message',
    summary:
      'say something to the agent working now — the text is for that agent, not for later activities',
  },
  {
    name: 'ask',
    summary:
      'ask a finished activity a question — the text is the question; it still remembers the conversation',
  },
  {
    name: 'amend',
    summary:
      'have a finished activity revise its own work — the text is the revision to make, not a standing instruction; later activities are not rerun',
  },
  {
    name: 'join',
    summary: "step into a stopped run's conversation",
  },
  {
    name: 'report',
    summary: 'where a run got to, and what to run to finish it',
  },
  {
    name: 'report-json',
    summary: 'the same, as JSON for an agent to parse',
  },
  {
    name: 'sessions',
    summary: 'the last 10 runs',
  },
  {
    name: 'activity-runs',
    summary: 'activity run status in sequence',
  },
  {
    name: 'tail',
    summary: 'the live event tail',
  },
  {
    name: 'procs',
    summary: 'what a run has alive right now, with pids',
  },
  {
    name: 'observe',
    summary:
      'boot the trace UI with merged TOML ports and polling interval (4601, api on 4600 by default)',
  },
  {
    name: 'prune',
    summary: 'forget runs older than N days, on disk and in the trace together',
  },
  {
    name: 'update',
    summary:
      'repeat repository setup: add a missing pi-crust.toml, bring .env.pi-crust.example up to date, clear obsolete stamped runtime paths',
  },
]
