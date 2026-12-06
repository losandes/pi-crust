import type {
  TEnvelopeBase,
  TGate,
  TGateReport,
} from '../../../../lib/contracts'
import { addCheck, buildOutput, emptyReport } from '../../../../lib/contracts'
import { fileExists, humanSize } from '../../../../lib/system'
import type { TPublication } from '../typedefs/publication'
import { resolveClaimedPath } from './envelope-base-gates'

const claimedChangedFiles = (envelope: TEnvelopeBase): readonly string[] => {
  const claimed = (envelope as { changed_files?: unknown }).changed_files
  return Array.isArray(claimed)
    ? claimed.filter((f) => typeof f === 'string')
    : []
}

/**
 * Every file claimed changed must be a file this run actually changed.
 *
 * Two kinds of evidence, because a change is not always a file you can stat.
 * A path that exists was written. A path that is gone but shows up in what
 * the run observed was deleted — the destination half of a move, or a
 * removal, both of which an Activity is right to report. Only a claim with
 * neither behind it is the thing this gate exists to catch: work reported
 * that nobody can find.
 */
export const diffMatchesClaims: TGate = {
  name: 'diff_matches_claims',
  check: (envelope, run, changedPaths) => {
    const observed = new Set(
      changedPaths.map((path) => resolveClaimedPath(run, path).target),
    )

    return claimedChangedFiles(envelope).reduce<TGateReport>((report, path) => {
      const { target, note } = resolveClaimedPath(run, path)
      if (fileExists(target)) {
        return addCheck(
          report,
          path,
          true,
          `exists, ${humanSize(target)} ${note}`.trim(),
        )
      }

      return observed.has(target)
        ? addCheck(
            report,
            path,
            true,
            `gone from the tree, and observed as changed by this run ${note}`.trim(),
          )
        : addCheck(
            report,
            path,
            false,
            'claimed changed, but it is not on disk and this run did not change it',
          )
    }, emptyReport)
  },
}

export const buildContract: TPublication = {
  contract: 'build',
  envelopes: [buildOutput],
  gates: [diffMatchesClaims],
}
