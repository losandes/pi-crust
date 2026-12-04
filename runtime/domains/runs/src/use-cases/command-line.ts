/**
 * The command a developer types, composed in one place.
 *
 * Everything pi-crust prints for a person to run is a `crust` recipe.
 * The alternative — the `bun <path>` line that actually executes — names an
 * install directory, and since the runtime left the stamp there is no install
 * directory a relative path can reach: `.pi-crust/` holds `config/`, `data/`
 * and `prompts/` and nothing else. A printed path there is a
 * command that cannot run, on the one output whose whole job is to be pasted.
 *
 * So the mapping from an entry point to its recipe lives here, used by the
 * reporter and by the command builder, rather than being spelled out at each
 * site that prints something.
 */

/**
 * The recipe that runs a chain, named once.
 *
 * Every other entry point is a capability with a recipe of the same name;
 * this is the one whose recipe name and file name differ, because the file is
 * the Composer — engine vocabulary — and the recipe is what a developer does.
 */
export const RUN_RECIPE = 'run'

/** A command and its arguments as the argv a person types: `crust <command> ...args`. */
export const crustArgv = (
  command: string,
  args: readonly string[],
): readonly string[] => ['crust', command, ...args]

/**
 * The command as a person would type it.
 *
 * Quoting is deliberately minimal: a quote around every argument is noise
 * that hides the one argument that genuinely needed quoting.
 */
export const shellLine = (argv: readonly string[]): string =>
  argv
    .map((part) => (/^[\w.,+/=:-]+$/.test(part) ? part : JSON.stringify(part)))
    .join(' ')
