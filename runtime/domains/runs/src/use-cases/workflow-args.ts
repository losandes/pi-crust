export type TCliArgs = Readonly<{
  /** inline text or a path to a prompt file */
  prompt: string
  config: string
  runId: string | undefined
  /**
   * What the judging activities judge: a ref, a range, a directory, or a glob.
   *
   * `--scope` is the name, because a directory is not a base of anything.
   * `--base` remains an alias: it meant a ref long before paths were allowed,
   * and every script and habit that uses it must keep working.
   */
  base: string | undefined
  /** skip activityRuns already recorded successful for this run_id */
  resume: boolean
  /**
   * The Composer only: the chain, as Stages.
   *
   * `,` ends a Stage and `+` joins Activities into one concurrent Stage, so
   * `plan,build,review+code-review` is three Stages, the last of which runs
   * two Activities at once. See `parse-activities.ts` for the whole grammar.
   */
  activities: string | undefined
  /** `compose.ts` only: a Lifecycle by name, from crust.lifecycles.toml */
  lifecycle: string | undefined
  /** Per-activity model and thinking overrides, for this run only. */
  models: string | undefined
  /**
   * Stages after which the run stops and waits for you, comma-separated.
   *
   * Opt-in, never opt-out: a run with no flag behaves exactly as it did
   * before. `--approve-after` rather than `--gate`, because a gate does not
   * say which side of the stage it falls on — the named stage RUNS, and the
   * chain stops before the next one begins.
   */
  approveAfter: string | undefined
  /**
   * `--commit false`, and nothing else.
   *
   * Delivery is a property of each Activity: one that declares
   * `commit: true` lands its own change once its gates pass. This flag only
   * SUBTRACTS — there is no `--commit true`, because a flag granting a
   * permission the registry withheld would make a run behave in a way
   * nobody reading the registry could predict.
   *
   * It takes a value rather than being a bare switch, so it joins the
   * value-flag list; a bare flag would consume the prompt as its value.
   */
  commit: string | undefined
  /**
   * Echo each agent's thinking and prose to the terminal as it arrives.
   *
   * Off by default. An unattended run that prints a model's reasoning buries
   * the one line that said what went wrong; a developer watching a run wants
   * exactly the opposite.
   */
  stream: boolean
  /**
   * How much the agents may decide for themselves, 0–100 in tens.
   *
   * `CRUST_TRUST_LEVEL` stands in when the flag is absent. A raised dial lets
   * a stage answer its own reversible questions instead of stopping the run,
   * and every such answer is reported at the end.
   */
  trustLevel: string | undefined
  /**
   * Where this run's handoff documents go.
   *
   * `{session_id}` (or `{run_id}`, an exact synonym) expands to the run id.
   * A relative value resolves against the repository root. Absent, the
   * directory is exactly what it has always been:
   * `<data_dir>/sessions/<run_id>/context_handoff`.
   */
  handoff: string | undefined
  /**
   * A human label for this run, shown instead of the lifecycle name on the
   * report, the `please` picker, and the visualizer's session card.
   */
  name: string | undefined
}>

export type TWorkflowArgs = TCliArgs & Readonly<{ promptPath?: string }>

/** Parsed args with the prompt resolved from a file when it names one. */
export const workflowArgs = (
  args: TCliArgs,
  prompt: string,
): TWorkflowArgs => ({
  ...args,
  prompt,
  ...(prompt === args.prompt ? {} : { promptPath: args.prompt }),
})
