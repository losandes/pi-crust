import { importOutput, type TUpstream } from '../../../../lib/contracts'

export const forkSource = (
  upstream: readonly TUpstream[],
  agentName: string,
): string | undefined => {
  const entry = upstream.find((item) => item.activity === 'import')
  const parsed = importOutput.schema.safeParse(entry?.envelope)
  return parsed.success
    ? parsed.data.sources.find(
        (source) =>
          source.kind === 'pi-session' && source.forked_activity === agentName,
      )?.address
    : undefined
}
