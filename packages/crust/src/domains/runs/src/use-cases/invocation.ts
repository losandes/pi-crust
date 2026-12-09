export const INVOCATION_FILENAME = 'invocation.json'
export const RUN_ID_FLAG = '--run-id'
export const RUN_ID_SHORT = '-id'
export const RESUME_FLAG = '--resume'
export const RESUME_SHORT = '-r'
export type TInvocation = Readonly<{
  command: string
  argv: readonly string[]
  cwd: string
}>
export const invocationOf = (
  argv: readonly string[],
): Pick<TInvocation, 'command' | 'argv'> => ({
  command: argv[2] ?? '',
  argv: argv.slice(3),
})
export const resumeArgv = (
  argv: readonly string[],
  runId: string,
): readonly string[] => [
  ...argv.filter(
    (token, index) =>
      !(
        [RUN_ID_FLAG, RUN_ID_SHORT, RESUME_FLAG, RESUME_SHORT].includes(
          token,
        ) ||
        [RUN_ID_FLAG, RUN_ID_SHORT].includes(argv[index - 1] ?? '') ||
        [RUN_ID_FLAG, RUN_ID_SHORT].some((flag) => token.startsWith(`${flag}=`))
      ),
  ),
  RUN_ID_FLAG,
  runId,
  RESUME_FLAG,
]
export const earlierVersionReason = (runId: string): string =>
  `cannot resume ${runId}: it was recorded by an earlier version of pi-crust, and this version cannot resume it`
