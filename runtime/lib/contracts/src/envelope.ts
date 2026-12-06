/**
 * Envelopes — the agent output types.
 *
 * Every agent call declares a concrete output type that its final JSON response
 * is parsed against. No untyped handoffs.
 *
 * The output contract is a SYNCED TRIAD: the schema here, the `## Report` JSON
 * example in that agent's `user.md`, and `outputType:` at every call site.
 * Change one, change all three in the same edit.
 *
 * Field names are snake_case because they are the wire contract with the model,
 * not an internal shape — the prompts ask for exactly these keys.
 */

import { z } from 'zod'
import { stanceFor } from './trust'

export const envelopeBaseSchema = z.object({
  status: z.enum(['success', 'fail']),
  /** one sentence: what happened */
  summary: z.string().default(''),
  /** paths written, usually inside context_handoff/ */
  artifacts: z.array(z.string()).default([]),
  /** what the next agent must know */
  notes_for_next_agent: z.string().default(''),
})

/** The base every agent's final JSON response shares. */
export type TEnvelopeBase = Readonly<z.infer<typeof envelopeBaseSchema>>

/**
 * One agent call's output contract, carried as a value.
 *
 * `name` goes in the `envelopes.output_type` column and into the correction
 * prompt; `fieldNames` is derived from the schema's shape so the "respond with
 * these fields" correction can never drift from the schema it is correcting.
 */
export type TEnvelopeSpec<TEnvelope extends TEnvelopeBase> = Readonly<{
  name: string
  schema: z.ZodType<TEnvelope>
  fieldNames: readonly string[]
  /** what makes an envelope of this contract acceptable */
  accepted: (envelope: TEnvelopeBase) => boolean
  /** whether this contract rules on a change somebody else made */
  judges: boolean
}>

/** The acceptance rule and judging flag one contract supplies. */
type TEnvelopeBehaviour = Readonly<
  Pick<TEnvelopeSpec<TEnvelopeBase>, 'accepted' | 'judges'>
>

/** What every contract takes unless it supplies its own. */
const DEFAULT_BEHAVIOUR: TEnvelopeBehaviour = {
  accepted: (envelope) => envelope.status === 'success',
  judges: false,
}

export const envelopeSpec = <TShape extends z.ZodRawShape>(
  name: string,
  schema: Readonly<z.ZodObject<TShape>>,
  behaviour: TEnvelopeBehaviour = DEFAULT_BEHAVIOUR,
): TEnvelopeSpec<Readonly<z.infer<z.ZodObject<TShape>>> & TEnvelopeBase> => ({
  name,
  schema: schema as unknown as z.ZodType<
    Readonly<z.infer<z.ZodObject<TShape>>> & TEnvelopeBase
  >,
  fieldNames: Object.keys(schema.shape),
  accepted: behaviour.accepted,
  judges: behaviour.judges,
})

// ── The context envelope ─────────────────────────────────────────────────────

/**
 * What a stage hands the next one, beyond its own payload.
 *
 * The lifecycle this factory follows (`adr/context/sdlc.md`) asks every stage
 * to distinguish what it ESTABLISHED from what it DECIDED, ASSUMED, or could
 * not answer. Prose cannot carry that distinction — "we'll use Postgres" reads
 * the same whether it was measured, chosen, or guessed — and a later stage
 * that cannot tell them apart has no way to know which of its foundations is
 * soft.
 *
 * Every field is REQUIRED. A default would let an omission read as an
 * assertion: "no assumptions" is the single most consequential claim a stage
 * makes, and it has to be made on purpose. An empty array is a fine answer and
 * a deliberate one.
 */

/** Something established, and what established it. */
export const factSchema = z.object({
  fact: z.string(),
  /** a path:line, a command and its exit status, a document, an observation */
  evidence: z.string(),
})
export type TFact = Readonly<z.infer<typeof factSchema>>

/** Something chosen, and why — so the next stage need not re-decide it. */
export const decisionSchema = z.object({
  decision: z.string(),
  rationale: z.string(),
})
export type TDecision = Readonly<z.infer<typeof decisionSchema>>

/**
 * Something believed but not established, and what would disprove it.
 *
 * `invalidated_by` is what makes an assumption actionable rather than
 * decorative: it is the regression trigger, and a stage that cannot say what
 * would disprove its assumption has not finished thinking about it.
 */
export const assumptionSchema = z.object({
  assumption: z.string(),
  invalidated_by: z.string(),
})
export type TAssumption = Readonly<z.infer<typeof assumptionSchema>>

/**
 * A question this stage could not answer.
 *
 * Three fields, and each one answers a different reader.
 *
 * `consequential` is for the REPORT: would a later stage have had to invent
 * this. It is what makes a decision worth a person's attention afterwards.
 * It used to be the escalation switch too, and that was the mistake — nearly
 * every interesting question is consequential, so a dial reading it stopped
 * on nearly everything.
 *
 * `provisional_answer` is the escalation switch now, by its absence. '' means
 * "I have no defensible guess", and an autonomous run that proceeds on no
 * guess is inventing rather than deciding. Anything else means the stage is
 * prepared to act and be corrected, which is what a colleague does.
 *
 * `beyond_this_run` is the other reason to stop, and it replaced
 * `irreversible`. The old field asked whether the ANSWER names something
 * costly to undo — a schema, a migration, a public interface — which an
 * agent answers "yes" to constantly and correctly, while the run in front of
 * it was only writing a document. The question that matters is narrower and
 * is about THIS RUN: would acting reach outside what discarding this run's
 * output would undo. A push, a deploy, a migration against real data, spend,
 * an external side effect. Designing a schema is not beyond this run.
 * Applying it is.
 */
export const questionSchema = z.preprocess(
  /*
   * A question written before the rename still parses.
   *
   * This is not politeness toward old data: a resumed run READS ITS OWN
   * ENVELOPES BACK, so a renamed field does not degrade a stale trace, it
   * kills the next resume of a live one. Observed exactly that way — a run
   * waiting at a gate was resumed, died in startup on
   * `unresolved.0.beyond_this_run`, and left its session row saying
   * "running" with nothing running.
   *
   * `irreversible` is mapped rather than defaulted. It asked a broader
   * question than this one does, so a `true` becomes a `true` here and is
   * at worst one unnecessary stop; defaulting the field to false would
   * silently un-gate a question somebody had already been asked.
   */
  (value) => {
    if (value === null || typeof value !== 'object') return value
    const question = value as Record<string, unknown>
    if ('beyond_this_run' in question || !('irreversible' in question)) {
      return question
    }
    const { irreversible, ...rest } = question
    return { ...rest, beyond_this_run: irreversible }
  },
  z.object({
    question: z.string(),
    /** would a later stage have had to invent this — for the report, not the gate */
    consequential: z.boolean(),
    /** would acting reach outside what discarding this run would undo */
    beyond_this_run: z.boolean(),
    /** what this stage would do unasked — '' when there is no defensible guess */
    provisional_answer: z.string(),
  }),
)
export type TQuestion = Readonly<z.infer<typeof questionSchema>>

/** A known way this could fail, and what would blunt it. */
export const riskSchema = z.object({
  risk: z.string(),
  mitigation: z.string(),
})
export type TRisk = Readonly<z.infer<typeof riskSchema>>

/**
 * The stage's claim that it did its job, and the evidence for it.
 *
 * Not "did the activityRun run" — the harness knows that. This is the stage ruling
 * on its own objective, which the next stage's intake is entitled to reject.
 */
export const objectiveSchema = z.object({
  met: z.boolean(),
  evidence: z.string(),
})
export type TObjective = Readonly<z.infer<typeof objectiveSchema>>

/**
 * A stage asking to go BACK, because evidence invalidated earlier work.
 *
 * `activity: ''` means no regression, and is the ordinary answer. Anything else
 * names the earliest stage whose output is now wrong — not the one that is
 * merely inconvenient, and not the stage before this one by reflex.
 *
 * The record is blunt about why this exists: do not compensate for an invalid
 * upstream decision with downstream complexity. A builder that discovers the
 * design cannot work has found something, and the cheap move is to say so
 * rather than to build a workaround nobody will understand in a month.
 */
export const regressionSchema = z.object({
  /** '' for none, else the stage to return to */
  activity: z.string(),
  /** the evidence that invalidated it — not an opinion about it */
  because: z.string(),
})
export type TRegression = Readonly<z.infer<typeof regressionSchema>>

export const contextEnvelopeSchema = envelopeBaseSchema.extend({
  facts: z.array(factSchema),
  decisions: z.array(decisionSchema),
  assumptions: z.array(assumptionSchema),
  unresolved: z.array(questionSchema),
  risks: z.array(riskSchema),
  objective_met: objectiveSchema,
  regress_to: regressionSchema,
})

export const questionsOf = (
  envelope: TEnvelopeBase | undefined,
): readonly TQuestion[] => {
  const parsed =
    envelope === undefined
      ? undefined
      : contextEnvelopeSchema.safeParse(envelope)
  return parsed === undefined || !parsed.success ? [] : parsed.data.unresolved
}

/** Questions this run's trust level reserves for a person. */
export const blockingQuestions = (
  envelope: TEnvelopeBase | undefined,
  level: number,
): readonly string[] =>
  questionsOf(envelope)
    .filter(
      (question) =>
        stanceFor({
          level,
          answerable: question.provisional_answer.trim() !== '',
          beyondThisRun: question.beyond_this_run,
          consequential: question.consequential,
        }) === 'gate',
    )
    .map((question) => question.question)

/** What a stage asked to go back to, or undefined when it did not ask. */
export const regressionOf = (
  envelope: TEnvelopeBase | undefined,
): TRegression | undefined => {
  const parsed =
    envelope === undefined
      ? undefined
      : contextEnvelopeSchema.safeParse(envelope)
  if (parsed === undefined || !parsed.success) {
    return undefined
  }
  return parsed.data.regress_to.activity === ''
    ? undefined
    : parsed.data.regress_to
}

/** Every agent stage's envelope. Code-built envelopes extend the base instead. */
export type TContextEnvelope = Readonly<z.infer<typeof contextEnvelopeSchema>>

// ── Concrete output types ────────────────────────────────────────────────────

/**
 * Narrow an envelope travelling as `TEnvelopeBase` back to its own shape.
 *
 * `TActivityContext.previous` is the base type, because a context is folded through
 * activities that each produce something different. Every consumer therefore has to
 * say what it expects, and saying it with `as` is a lie the compiler cannot
 * check: a `review` activity handed an `identify` envelope would read `.approved`
 * as `undefined`, conclude the review did not approve, and spend a build-sized
 * call revising against a verdict that was never cast.
 *
 * The schema already exists for every envelope. Use it: `undefined` here means
 * "this is not that kind of envelope", which a caller can act on honestly.
 */
export const narrowEnvelope = <TEnvelope extends TEnvelopeBase>(
  spec: TEnvelopeSpec<TEnvelope>,
  envelope: TEnvelopeBase | undefined,
): TEnvelope | undefined => {
  if (envelope === undefined) {
    return undefined
  }
  const parsed = spec.schema.safeParse(envelope)
  return parsed.success ? (parsed.data as TEnvelope) : undefined
}

/**
 * `prompt` only: one agent, one question, no stage.
 *
 * Deliberately NOT a context envelope. The lifecycle fields exist so a stage
 * can hand its successor something it can rely on, and a one-shot prompt has
 * no successor. Demanding them here would be ceremony, and ceremony is how a
 * required field becomes something an agent fills in to get past it.
 */
export const genericOutputSchema = envelopeBaseSchema
export type TGenericOutput = Readonly<z.infer<typeof genericOutputSchema>>
export const genericOutput = envelopeSpec('GenericOutput', genericOutputSchema)

/**
 * One reviewer finding the writer is answering with evidence instead of a fix.
 *
 * `finding` quotes the blocking item it answers, so the harness can match the
 * two without guessing. `evidence` is the part that makes it a dispute rather
 * than a refusal — see `typedefs/dispute.ts::hasEvidenceShape`.
 */
export const disputeSchema = z.object({
  finding: z.string(),
  evidence: z.string(),
  reason: z.string().default(''),
})
export type TDispute = Readonly<z.infer<typeof disputeSchema>>

export const planOutputSchema = contextEnvelopeSchema.extend({
  // Subject for committing the PLAN — the spec file the planner wrote, not the
  // implementation it describes. Each agent's commit_message covers its own
  // work product, so a chain that commits per activity never reuses one agent's
  // words for another agent's diff.
  commit_message: z.string().default(''),
  /** the plan files this revise rewrote; empty on a first-attempt plan */
  changed_files: z.array(z.string()).default([]),
  /** findings answered with evidence rather than a rewrite */
  disputes: z.array(disputeSchema).default([]),
})
export type TPlanOutput = Readonly<z.infer<typeof planOutputSchema>>
export const planOutput = envelopeSpec('PlanOutput', planOutputSchema)

export const buildOutputSchema = contextEnvelopeSchema.extend({
  /**
   * REQUIRED, not defaulted: this is the builder's claim about what it
   * touched, and `diff_matches_claims` checks it. A default would let an
   * omission read as "I changed nothing", which is a claim nobody made.
   */
  changed_files: z.array(z.string()),
  /** consumed by the git commit activityRun */
  commit_message: z.string().default(''),
  /** findings answered with evidence rather than a change; empty on a plain build */
  disputes: z.array(disputeSchema).default([]),
})
export type TBuildOutput = Readonly<z.infer<typeof buildOutputSchema>>
export const buildOutput = envelopeSpec('BuildOutput', buildOutputSchema)

export const scoutFindingSchema = z.object({
  file: z.string(),
  note: z.string().default(''),
})
export type TScoutFinding = Readonly<z.infer<typeof scoutFindingSchema>>

export const scoutOutputSchema = contextEnvelopeSchema.extend({
  /** REQUIRED: what the scout found. An empty recon has to be asserted. */
  findings: z.array(scoutFindingSchema),
})
export type TScoutOutput = Readonly<z.infer<typeof scoutOutputSchema>>
export const scoutOutput = envelopeSpec('ScoutOutput', scoutOutputSchema)

/**
 * How a researcher came to know something.
 *
 * The distinction every one of the research disciplines insists on: what was
 * OBSERVED differs from what is DOCUMENTED, and both differ from what was
 * INFERRED. Collapsing them is how "the docs say it retries" becomes "it
 * retries" and then becomes a design that assumes retries nobody has seen.
 */
export const SOURCE_CLASSES = ['observed', 'documented', 'inferred'] as const

export const researchFindingSchema = z.object({
  /** what is true, stated so it can be contradicted */
  finding: z.string(),
  /** how it is known: a path:line, a URL, a command and its output, a dataset */
  evidence: z.string().default(''),
  source: z.enum(SOURCE_CLASSES).default('inferred'),
  /**
   * How sure, and why — low confidence with a reason is useful; a bare number
   * is not. Defaulted low: a finding that forgot to say must not read as sure.
   */
  confidence: z.enum(['low', 'medium', 'high']).default('low'),
  /**
   * Sources that disagree with this one. Triangulation is in every brief, and
   * a contradiction that is found and then dropped is worse than one never
   * looked for, because the next reader has no idea it existed.
   */
  contradicts: z.string().default(''),
})
export type TResearchFinding = Readonly<z.infer<typeof researchFindingSchema>>

/**
 * One schema for every research discipline, technical through to data.
 *
 * They investigate different subjects and read different sources, but they
 * answer the same contract: here is what is true, here is how I know, here is
 * how sure I am, and here is what I could not settle. The activity name already
 * records which discipline asked, so a field repeating it would be a second
 * source of truth. Six near-identical schemas would drift apart within a
 * month, and every consumer would have to learn all six.
 */
export const researchOutputSchema = contextEnvelopeSchema.extend({
  /** REQUIRED: what was established. Research that found nothing must say so. */
  findings: z.array(researchFindingSchema),
  /**
   * What would change the answer, and what nobody looked at. Named separately
   * from `unresolved` because that is "I could not answer this"; this is "I
   * did not look here, and you should know the shape of the hole".
   */
  not_investigated: z.array(z.string()).default([]),
})
export type TResearchOutput = Readonly<z.infer<typeof researchOutputSchema>>
export const researchOutput = envelopeSpec(
  'ResearchOutput',
  researchOutputSchema,
)

/** One screen, view or component, specified closely enough to build. */
export const designSurfaceSchema = z.object({
  /** what it is called, as a person would refer to it */
  name: z.string(),
  /** structure, grouping, ordering, responsive behaviour */
  layout: z.string().default(''),
  /** every meaningful state: loading, empty, error, disabled, success */
  states: z.array(z.string()).default([]),
  /** keyboard behaviour, focus order, labelling, announcements */
  accessibility: z.string().default(''),
  /** components, tokens and patterns reused rather than invented */
  reuses: z.array(z.string()).default([]),
})
export type TDesignSurface = Readonly<z.infer<typeof designSurfaceSchema>>

/**
 * A design somebody else can implement without inventing UX decisions.
 *
 * `unspecified` is required rather than optional, because the brief turns on
 * it: a spec that silently omits a state hands that decision to whoever
 * implements it, unknowingly. Saying "this is deliberately open" is a design
 * decision; saying nothing is an accident with the same appearance.
 */
export const uxDesignOutputSchema = contextEnvelopeSchema.extend({
  surfaces: z.array(designSurfaceSchema),
  /** what was decided to satisfy a requirement, versus what research dictated */
  design_decisions: z.array(decisionSchema).default([]),
  /** deliberately left open, and what would settle it */
  unspecified: z.array(z.string()).default([]),
})
export type TUxDesignOutput = Readonly<z.infer<typeof uxDesignOutputSchema>>
export const uxDesignOutput = envelopeSpec(
  'UxDesignOutput',
  uxDesignOutputSchema,
)

/** One activity in a planned chain, with the wiring a DAG will later need. */
export const plannedStepSchema = z.object({
  /** MUST be an Activity this repository registers — `steps_valid` refuses the rest */
  activity: z.string(),
  /** why this activity earns its place, in terms of the outcome */
  because: z.string().default(''),
  /**
   * Which earlier activities it needs the output of. Recorded now and unused: the
   * runner is sequential today, so this is the DAG's evidence being gathered
   * before the DAG exists rather than reconstructed afterwards.
   */
  depends_on: z.array(z.string()).default([]),
  /** what should reach it from those activities, in words */
  inputs: z.string().default(''),
})
export type TPlannedStep = Readonly<z.infer<typeof plannedStepSchema>>

/**
 * A workflow, chosen rather than assumed.
 *
 * `steps` is ordered and is the authority on execution order; `plan` carries
 * the same Activities with their reasons and dependencies. Two fields for one
 * list is a real cost, accepted because the ordered list is what a machine
 * runs and the annotated one is what a person reads — and conflating them put
 * prose where the chain has to go.
 *
 * The field is still spelled `steps`. It is a contract with the prompts that
 * ask for it and with every trace already written: renaming it would make a
 * resumed run read its own recorded plan as empty. The vocabulary around it
 * is Activities; the wire key is not a place to say so.
 */
export const operatorPlanOutputSchema = contextEnvelopeSchema.extend({
  /** REQUIRED: the chain, in execution order. Empty means "nothing to do". */
  steps: z.array(z.string()),
  plan: z.array(plannedStepSchema).default([]),
  /** what the run is for, in the operator's words — the outcome it aimed at */
  outcome: z.string().default(''),
  /** activities considered and rejected, so nobody re-proposes them */
  excluded: z.array(z.string()).default([]),
  /** how a reader knows the chain finished the job */
  completion: z.string().default(''),
})
export type TOperatorPlanOutput = Readonly<
  z.infer<typeof operatorPlanOutputSchema>
>
export const operatorPlanOutput = envelopeSpec(
  'OperatorPlanOutput',
  operatorPlanOutputSchema,
)

/** One thing the request (or plan) asked for, and whether it is there. */
export const reviewFindingSchema = z.object({
  /** the ask, in the requester's words */
  requirement: z.string(),
  met: z.boolean(),
  /** the reviewer's grade; only `blocking` decides what blocks */
  severity: z.enum(['blocker', 'major', 'nit']).default('nit'),
  /** where it lives, or what is missing */
  evidence: z.string().default(''),
})
export type TReviewFinding = Readonly<z.infer<typeof reviewFindingSchema>>

/** Confirmation that what was built is what was asked for — not a test run. */
export const reviewOutputSchema = contextEnvelopeSchema.extend({
  /** REQUIRED: the verdict. A defaulted verdict is not a verdict. */
  approved: z.boolean(),
  /**
   * REQUIRED: the rulings the verdict rests on. Defaulted to empty, a
   * reviewer that forgot to report them would pass `verdict_consistent`
   * with nothing unmet — an approval backed by no reasoning at all.
   */
  findings: z.array(reviewFindingSchema),
  /** REQUIRED: what must change before approval; `[]` has to be deliberate. */
  blocking: z.array(z.string()),
})
export type TReviewOutput = Readonly<z.infer<typeof reviewOutputSchema>>
export const reviewOutput = envelopeSpec('ReviewOutput', reviewOutputSchema, {
  accepted: (envelope) =>
    (envelope as Readonly<{ approved?: boolean }>).approved === true,
  judges: true,
})

/**
 * 1.2 Identify — what outcome is wanted, and how success will be recognised.
 *
 * `success_criteria` is the field the whole lifecycle hinges on. It is set
 * here, numbered `SC<n>` in the handoff document in the same order, covered
 * by the plan, and ruled against one entry at a time by `outcome-review`.
 * Without it, "did we build the right thing" has no answer but opinion.
 *
 * Downstream Activities reach the criteria through the handoff DOCUMENT
 * rather than through this envelope: `previous_envelope` carries only the
 * immediately preceding Activity, so a reviewer three stages later never
 * sees this report. `{handoff}/identify.md` is the carrier, and the prompts
 * for `plan` and `outcome-review` name that path for exactly this reason.
 *
 * There is deliberately no `requirements` field. What must be observably
 * true is `success_criteria`; what already limits the solution space is
 * `constraints`; what a builder MUST do is the plan's numbered requirements,
 * decided a stage later. A third list here only ever held rephrasings of the
 * other two, and whichever list the plan failed to notice went unenforced.
 */
export const identifyOutputSchema = contextEnvelopeSchema.extend({
  /** the outcome wanted, without prescribing how */
  outcome: z.string(),
  /** REQUIRED: how success is recognised, in observable terms */
  success_criteria: z.array(z.string()),
  /** what this does NOT cover — scope is a boundary, not a wish */
  out_of_scope: z.array(z.string()),
  /** what already limits the solution space, each traceable to its source */
  constraints: z.array(z.string()),
})
export type TIdentifyOutput = Readonly<z.infer<typeof identifyOutputSchema>>
export const identifyOutput = envelopeSpec(
  'IdentifyOutput',
  identifyOutputSchema,
)

export const FEEDBACK_DISPOSITIONS = [
  'valid-in-scope',
  'valid-out-of-scope',
  'valid-already-handled',
  'wrong',
  'preference',
  'ambiguous',
] as const

export const FEEDBACK_REMEDIES = ['none', 'sound', 'rejected'] as const

export const feedbackFindingSchema = z.object({
  /** F1, F2, … — the finding's heading in the document */
  id: z.string(),
  /** who wrote the comment */
  author: z.string(),
  /** the surface, the path:line and thread state when inline, and the comment's URL */
  location: z.string(),
  /** the one claim this finding rules on */
  claim: z.string(),
  disposition: z.enum(FEEDBACK_DISPOSITIONS),
  /** what settles the ruling: a path:line, a command and its exit status, or the reason */
  evidence: z.string(),
  /** the ruling on a proposed change, separate from the ruling on the problem */
  remedy: z.enum(FEEDBACK_REMEDIES),
  /** the evidence against the proposed change when `remedy` is 'rejected', else '' */
  remedy_evidence: z.string(),
  /** the SC<n> derived from this finding; [] unless it is valid-in-scope */
  criteria: z.array(z.string()),
})

export const triagedPullRequestSchema = z.object({
  url: z.string(),
  head_branch: z.string(),
  /** the checked-out commit the claims were checked against */
  checked_commit: z.string(),
})

/**
 * Writes `{handoff}/identify.md` because `plan`, `test`, `outcome-review` and
 * `gh-pull-request` read the criteria and the outcome from that file by name.
 * `status: "fail"` stops the chain when no finding is valid and in scope.
 * `triage_supported` checks `findings[].criteria` against `success_criteria`.
 */
export const triageFeedbackOutputSchema = identifyOutputSchema.extend({
  pull_request: triagedPullRequestSchema,
  findings: z.array(feedbackFindingSchema),
})
export type TTriageFeedbackOutput = Readonly<
  z.infer<typeof triageFeedbackOutputSchema>
>
export const triageFeedbackOutput = envelopeSpec(
  'TriageFeedbackOutput',
  triageFeedbackOutputSchema,
)

/**
 * 1.2b Diagnose — what is ACTUALLY happening, and why.
 *
 * A bug report is a symptom, usually written by someone who cannot see the
 * code. Running `identify` on one produces a confident outcome statement
 * derived from a guess, which is the exact failure this stage exists to stop:
 * nothing downstream can tell that the cause was invented rather than found.
 *
 * `reproduced: false` is a SUCCESS. Failing to reproduce is a real finding and
 * often the most valuable one — it says the report is incomplete, intermittent,
 * or environmental, and it sends a question back to a human instead of sending
 * a fabricated root cause forward to a builder.
 *
 * `confidence` is required and separate from `status` for the same reason:
 * "I found it" and "this is my best guess" are different claims, and a builder
 * that cannot tell them apart will treat both as instructions.
 */
export const diagnosisOutputSchema = contextEnvelopeSchema.extend({
  /** could the reported behaviour be made to happen on purpose */
  reproduced: z.boolean(),
  /** the exact sequence that triggers it — empty when it could not be reproduced */
  steps_to_reproduce: z.array(z.string()),
  /** the mechanism, not the symptom: what the code does that produces this */
  root_cause: z.string(),
  /** what was observed that supports the cause — logs, output, failing input */
  evidence: z.array(z.string()),
  /** how sure, and honestly: a guess labelled as a finding is the worst output */
  confidence: z.enum(['confirmed', 'likely', 'unproven']),
  /** paths the cause lives in, for whoever fixes it */
  suspect_files: z.array(z.string()),
  /**
   * A test that fails BECAUSE of this bug, if one can exist.
   *
   * Activities are required; a test is desired. A failing test turns "it should not
   * do that" into something a builder can finish against and a reviewer can
   * check, and it keeps the bug fixed after everyone has forgotten it.
   *
   * It is not always possible — the cause may be outside the codebase,
   * non-deterministic, or only intermittently reproducible — so `''` is a
   * legitimate answer, and the reason belongs in `assumptions` or `unresolved`
   * rather than in a test that pretends to prove something.
   */
  reproducing_test: z.string(),
})
export type TDiagnosisOutput = Readonly<z.infer<typeof diagnosisOutputSchema>>
export const diagnosisOutput = envelopeSpec(
  'DiagnosisOutput',
  diagnosisOutputSchema,
)

/**
 * 1.3 Conceptualize — what the solution must MEAN and DO.
 *
 * Logical, never physical. `candidates` with `rejected_because` is what stops
 * the chosen approach looking inevitable to everyone downstream: an approach
 * nobody recorded rejecting gets re-proposed at the worst moment.
 */
export const candidateSchema = z.object({
  approach: z.string(),
  rejected_because: z.string(),
})
export type TCandidate = Readonly<z.infer<typeof candidateSchema>>

export const conceptualizeOutputSchema = contextEnvelopeSchema.extend({
  /** the responsibilities and relationships, in domain language */
  logical_architecture: z.string(),
  capabilities: z.array(z.string()),
  /** what must hold, whatever the implementation turns out to be */
  invariants: z.array(z.string()),
  candidates: z.array(candidateSchema),
  /** what must be knowable about this in operation, decided before building */
  observability_questions: z.array(z.string()),
})
export type TConceptualizeOutput = Readonly<
  z.infer<typeof conceptualizeOutputSchema>
>
export const conceptualizeOutput = envelopeSpec(
  'ConceptualizeOutput',
  conceptualizeOutputSchema,
)

/**
 * 2.2 Design — how the logical architecture physically exists here.
 *
 * `observability` answers the questions `conceptualize` raised, with the
 * cheapest reliable evidence rather than everything that could be logged.
 */
export const designOutputSchema = contextEnvelopeSchema.extend({
  /** components, interfaces, schemas, data flow — the physical shape */
  physical_architecture: z.string(),
  /** signal -> what question it answers; bounded on purpose */
  observability: z.array(z.string()),
  /** decisions durable enough that someone would otherwise rediscover them */
  records_to_write: z.array(z.string()),
})
export type TDesignOutput = Readonly<z.infer<typeof designOutputSchema>>
export const designOutput = envelopeSpec('DesignOutput', designOutputSchema)

/**
 * The GitHub issue a discovery chain ended by opening.
 *
 * An issue is an external resource with a number GitHub assigned.
 * The three fields are required and mutually checkable —
 * `issueCreated` refuses an envelope whose number or repository disagrees
 * with the URL, so a chain cannot report success on an issue nobody opened.
 */
export const ghIssueOutputSchema = contextEnvelopeSchema.extend({
  /** e.g. https://github.com/losandes/pi-crust/issues/42 */
  issue_url: z.string(),
  /** the number GitHub assigned, as a number */
  issue_number: z.number().int().positive(),
  /** owner/name, as `gh` resolved it from the working directory's remote */
  repo: z.string(),
})
export type TGhIssueOutput = Readonly<z.infer<typeof ghIssueOutputSchema>>
export const ghIssueOutput = envelopeSpec('GhIssueOutput', ghIssueOutputSchema)

/*
 * There is no `verifyOutput`.
 *
 * It was the adapter a `verify` Activity used to hand a lint/test result
 * forward as an envelope. Repository tasks record `{item, ok, note}` checks
 * rather than an envelope — so
 * nothing built one, and a published contract nothing produces is a
 * contract an Activity can name and never receive.
 */

export const IMPORT_SOURCE_KINDS = [
  'github-issue',
  'document',
  'run',
  'pi-session',
] as const
export const UNATTRIBUTED_REASONS = [
  'outside-sections',
  'unknown-label',
  'annotating',
  'no-document',
  'chain-activity',
  'superseded',
  'already-present',
  'untrusted-author',
  'no-target',
] as const
export const importSourceSchema = z.object({
  kind: z.enum(IMPORT_SOURCE_KINDS),
  written: z.string().default(''),
  address: z.string().default(''),
  read_at: z.string().default(''),
  updated_at: z.string().default(''),
  number: z.number().default(0),
  run_id: z.string().default(''),
  sha256: z.string().default(''),
  head: z.string().default(''),
  differs_from_head: z.boolean().default(false),
  session_id: z.string().default(''),
  forked_session_id: z.string().default(''),
  forked_activity: z.string().default(''),
})
export const importedVersionSchema = z.object({
  address: z.string(),
  posted_at: z.string(),
  used: z.boolean(),
})
export const importedDocumentSchema = z.object({
  source: z.string().default(''),
  activity: z.string(),
  document: z.string(),
  status: z.enum(['imported', 'present']),
  address: z.string(),
  versions: z.array(importedVersionSchema),
  appended: z.array(z.string()),
})
export const importedCommentSchema = z.object({
  source: z.string().default(''),
  author: z.string(),
  association: z.string(),
  address: z.string(),
  posted_at: z.string(),
  edited_at: z.string(),
  placement: z.enum(['yielded', 'appended', 'unattributed']),
  documents: z.array(z.string()),
  reason: z.string(),
})
export const unattributedSchema = z.object({
  source: z.string().default(''),
  address: z.string(),
  label: z.string(),
  reason: z.enum(UNATTRIBUTED_REASONS),
})
export const importOutputSchema = envelopeBaseSchema.extend({
  sources: z.array(importSourceSchema).default([]),
  documents: z.array(importedDocumentSchema).default([]),
  comments: z.array(importedCommentSchema).default([]),
  unattributed: z.array(unattributedSchema).default([]),
  unattributed_status: z.enum(['none', 'imported', 'present']).default('none'),
})
export type TImportSource = Readonly<z.infer<typeof importSourceSchema>>
export type TImportOutput = Readonly<z.infer<typeof importOutputSchema>>
export const importOutput = envelopeSpec('ImportOutput', importOutputSchema)

/**
 * The terminal Activity's agent half: title and body for the pull request the
 * harness opens. The harness performs every git and `gh` operation; the
 * agent only composes prose.
 */
export const pullRequestOutputSchema = contextEnvelopeSchema.extend({
  /** at most 72 characters, naming the outcome rather than the Activity */
  title: z.string().default(''),
  /** the PR description, markdown, without the attribution block */
  body: z.string().default(''),
})
export type TPullRequestOutput = Readonly<
  z.infer<typeof pullRequestOutputSchema>
>
export const pullRequestOutput = envelopeSpec(
  'PullRequestOutput',
  pullRequestOutputSchema,
)

/**
 * Every envelope spec an Activity may name, by the name it is named by.
 *
 * Published rather than discovered: `crust.activities.toml` says
 * `output = "planOutput"`, and the loader resolves it here. A name nothing
 * publishes is refused at load, with this list as the answer to "what could
 * I have written instead" — which is the whole price of moving the registry
 * out of TypeScript, and it has to be paid as loudly as the compiler paid it.
 */
export const ENVELOPE_CATALOGUE: Readonly<
  Record<string, TEnvelopeSpec<TEnvelopeBase>>
> = {
  genericOutput,
  planOutput,
  buildOutput,
  scoutOutput,
  researchOutput,
  uxDesignOutput,
  operatorPlanOutput,
  reviewOutput,
  identifyOutput,
  triageFeedbackOutput,
  diagnosisOutput,
  conceptualizeOutput,
  designOutput,
  ghIssueOutput,
  pullRequestOutput,
} as unknown as Readonly<Record<string, TEnvelopeSpec<TEnvelopeBase>>>

export const ENVELOPE_NAMES: readonly string[] = Object.keys(ENVELOPE_CATALOGUE)

/** The spec an Activity named, or undefined when nothing publishes it. */
export const envelopeNamed = (
  name: string,
): TEnvelopeSpec<TEnvelopeBase> | undefined => ENVELOPE_CATALOGUE[name]

/**
 * What makes THIS envelope acceptable, decided by its own contract.
 *
 * A verdict is accepted when it approves; everything else is accepted when
 * it reports success. Carried by the spec rather than declared per Activity,
 * because it is a property of the shape: a `reviewOutput` that forgot to say
 * `approved` is not a review, whatever Activity produced it.
 */
export const envelopeAccepted = (
  spec: TEnvelopeSpec<TEnvelopeBase>,
  envelope: TEnvelopeBase,
): boolean => spec.accepted(envelope)

/** Does this contract rule on a change somebody else made? */
export const envelopeJudges = (spec: TEnvelopeSpec<TEnvelopeBase>): boolean =>
  spec.judges
