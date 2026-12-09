/**
 * The harness-owned parts of a pull request body: the issue link and the
 * `## Activities` list, one line per Activity. Both are kept short on
 * purpose: the full record of a run lives in its trace, not the PR.
 *
 * Every function here is pure: a facts record in, markdown out. `deliver`
 * (`gh-pull-request.ts`) assembles the record from `TRunState`, the config
 * and the working tree; nothing in this module reads a global, spawns a
 * process, or touches the filesystem. See issue #58 and
 * `specs/improve-pr-descriptions.md` for the requirements this satisfies.
 */

import type {
  TActivityRunState,
  TEnvelopeRecord,
  TRunState,
} from '../../../../lib/contracts'
import { importOutputSchema } from '../../../../lib/contracts'
import { latestByName } from '../../../trace'
/** Everything the renderers need, assembled by `deliver` and by the fallback. */
export type TBodyFacts = Readonly<{
  runId: string
  /** the Activity's prompt, one of two places an issue number may be named */
  prompt: string
  state: TRunState | undefined
  /** the terminal Activity's own name, excluded from `## Activities` */
  composedBy: string
}>

/** More than this many issues and no closing keyword is used (1.1.2). */
export const ISSUE_LINK_LIMIT = 3

// ── issue linking (1.1) ──────────────────────────────────────────────────

const ISSUE_HASH = /#(\d+)/g
const ISSUE_URL = /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/issues\/(\d+)/g

const numbersFrom = (text: string): readonly number[] => [
  ...[...text.matchAll(ISSUE_HASH)].map((match) => Number(match[1])),
  ...[...text.matchAll(ISSUE_URL)].map((match) => Number(match[1])),
]

const issueNumberFromEnvelope = (
  envelope: TEnvelopeRecord,
): number | undefined => {
  const raw = envelope.payload.issue_number
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0
    ? raw
    : undefined
}

/** Issue numbers named by the run, ascending, deduplicated (1.1.3). */
export const issueRefs = (facts: TBodyFacts): readonly number[] => {
  const fromText = [
    ...numbersFrom(facts.prompt),
    ...numbersFrom(facts.state?.request ?? ''),
  ]
  const fromEnvelopes = (facts.state?.envelopes ?? []).flatMap((envelope) => {
    const found = issueNumberFromEnvelope(envelope)
    const imported =
      envelope.valid && envelope.output_type === 'ImportOutput'
        ? importOutputSchema.safeParse(envelope.payload)
        : undefined
    const sources = imported?.success
      ? imported.data.sources
          .filter((source) => source.kind === 'github-issue')
          .map((source) => source.number)
      : []
    return [...(found === undefined ? [] : [found]), ...sources]
  })
  const all = [...fromText, ...fromEnvelopes].filter((n) => n > 0)
  return [...new Set(all)].toSorted((a, b) => a - b)
}

/** '' | 'closes #54, closes #55' | 'Refs #1, #2, #3, #4' (1.1.1, 1.1.2). */
export const issueLine = (refs: readonly number[]): string => {
  if (refs.length === 0) {
    return ''
  }
  return refs.length <= ISSUE_LINK_LIMIT
    ? refs.map((n) => `closes #${n}`).join(', ')
    : `Refs ${refs.map((n) => `#${n}`).join(', ')}`
}

const TITLE_LIMIT = 72

/** The title with its ` (#54)` suffix, never longer than 72 chars (1.1.4). */
export const titleWithIssues = (
  title: string,
  refs: readonly number[],
): string => {
  const eligible = refs.length > 0 && refs.length <= ISSUE_LINK_LIMIT
  const alreadyPresent = refs.every((n) => title.includes(`#${n}`))
  if (!eligible || alreadyPresent) {
    return title.slice(0, TITLE_LIMIT)
  }
  const suffix = ` (${refs.map((n) => `#${n}`).join(', ')})`
  if (suffix.length >= TITLE_LIMIT) {
    return title.slice(0, TITLE_LIMIT)
  }
  return title.length + suffix.length <= TITLE_LIMIT
    ? `${title}${suffix}`
    : `${title.slice(0, TITLE_LIMIT - suffix.length)}${suffix}`
}

/** A whole line that is the agent's own attempt at an issue link (1.1.5). */
const ISSUE_LINE_PATTERN =
  /^\s*(close[sd]?|fix(e[sd])?|resolve[sd]?|refs?)\b.*#\d+.*$/i

// ── '## Activities' ──────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null

const stringField = (value: unknown, field: string): string | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  const raw = value[field]
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

/** The envelope for an Activity Run: last valid record, else last, else none. */
const envelopeFor = (
  state: TRunState | undefined,
  activityRunName: string,
): TEnvelopeRecord | undefined => {
  const records = (state?.envelopes ?? []).filter(
    (envelope) => envelope.activityRun === activityRunName,
  )
  const valid = records.filter((envelope) => envelope.valid)
  return valid.at(-1) ?? records.at(-1)
}

/** `- build (success): <summary> Failed gates: x.` — one line per Activity. */
const activityLine = (
  activityRun: TActivityRunState,
  state: TRunState | undefined,
): string => {
  const envelope = envelopeFor(state, activityRun.name)
  const summary =
    envelope === undefined
      ? undefined
      : stringField(envelope.payload, 'summary')
  const failed = activityRun.gates
    .filter((gate) => !gate.passed)
    .map((gate) => gate.gate)
  const failedNote =
    failed.length === 0
      ? ''
      : ` Failed gates: ${[...new Set(failed)].join(', ')}.`
  const head = `- ${activityRun.name} (${activityRun.status})`
  return `${summary === undefined ? head : `${head}: ${summary}`}${failedNote}`
}

/** '## Activities', one line per Activity; '' when there is nothing to render. */
export const activitiesSection = (facts: TBodyFacts): string => {
  const activityRuns = facts.state?.activityRuns ?? []
  const latest = latestByName(activityRuns)
    .filter((activityRun) => activityRun.name !== facts.composedBy)
    .toSorted((a, b) => a.seq - b.seq)
  if (latest.length === 0) {
    return ''
  }
  const lines = latest.map((activityRun) =>
    activityLine(activityRun, facts.state),
  )
  return ['## Activities', '', ...lines].join('\n')
}

// ── body assembly (1.5) ──────────────────────────────────────────────────

const TOP_HEADING = /^##\s+(.+?)\s*$/

/** Remove every top-level section whose heading text matches one of `names`. */
const removeSections = (body: string, names: readonly string[]): string => {
  const lines = body.split('\n')
  const headings = lines.flatMap((line, idx) => {
    const match = TOP_HEADING.exec(line)
    const title = match?.[1]
    return title === undefined
      ? []
      : [{ idx, title: title.trim().toLowerCase() }]
  })
  const doomed = new Set<number>()
  headings.forEach((heading, position) => {
    if (!names.includes(heading.title)) {
      return
    }
    const next = headings[position + 1]
    const end = next === undefined ? lines.length : next.idx
    for (let line = heading.idx; line < end; line += 1) {
      doomed.add(line)
    }
  })
  return lines.filter((_, idx) => !doomed.has(idx)).join('\n')
}

/**
 * The agent's body, with issue lines and any '## Activities'/'## Checks'
 * removed. The agent cannot see check outcomes, so a '## Checks' it writes
 * would be an unverified claim; the harness renders none of its own.
 */
export const agentProse = (body: string): string =>
  removeSections(body, ['activities', 'checks'])
    .split('\n')
    .filter((line) => !ISSUE_LINE_PATTERN.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const OUT_OF_SCOPE_HEADING = /^##\s+out of scope\s*$/i

/** Insert the harness section before '## Out of scope', else append it (1.5.2). */
const withHarnessSections = (prose: string, harness: string): string => {
  if (harness === '') {
    return prose
  }
  const lines = prose.split('\n')
  const index = lines.findIndex((line) => OUT_OF_SCOPE_HEADING.test(line))
  if (index === -1) {
    return prose === '' ? harness : `${prose}\n\n${harness}`
  }
  const before = lines.slice(0, index).join('\n').replace(/\s+$/, '')
  const after = lines.slice(index).join('\n')
  return before === ''
    ? `${harness}\n\n${after}`
    : `${before}\n\n${harness}\n\n${after}`
}

/** The delivered body: issue line, agent prose, '## Activities' (1.5.1, 1.5.2). */
export const composedBody = (body: string, facts: TBodyFacts): string => {
  const issue = issueLine(issueRefs(facts))
  const prose = agentProse(body)
  const withSections = withHarnessSections(prose, activitiesSection(facts))
  return [issue, withSections].filter((part) => part !== '').join('\n\n')
}
