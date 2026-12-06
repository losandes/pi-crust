import type {
  TEnvelopeBase,
  TEnvelopeSpec,
  TGate,
} from '../../../../lib/contracts'

/** What one contract publishes: its envelope specs, and the checks each must pass. */
export type TPublication = Readonly<{
  /** the contract's name, so a collision can name both publishers */
  contract: string
  envelopes: readonly TEnvelopeSpec<TEnvelopeBase>[]
  gates: readonly TGate[]
}>

/** Every published envelope's own checks, by `spec.name`. */
export const indexByName = (
  publications: readonly TPublication[],
): Readonly<Record<string, readonly TGate[]>> => {
  const entries = publications.flatMap((publication) =>
    publication.envelopes.map((spec) => ({ spec, publication })),
  )
  return Object.fromEntries(
    entries.map(({ spec, publication }, index) => {
      const previous = entries
        .slice(0, index)
        .find((entry) => entry.spec.name === spec.name)
      if (previous !== undefined) {
        throw new Error(
          `envelope '${spec.name}' is published by both '${previous.publication.contract}' and '${publication.contract}' — one envelope has one owning contract`,
        )
      }
      return [spec.name, publication.gates]
    }),
  )
}
