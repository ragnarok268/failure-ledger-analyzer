import { computeConfidence, scoreRule } from "./scoring";
import { metadataForClass, RULES } from "./rules";
import {
  AmbiguityStatus,
  AnalysisOutput,
  FailureClass,
  IssueInput,
  ScoreBreakdown
} from "./types";

const OTHER_BREAKDOWN: ScoreBreakdown = {
  failure_class: "OTHER",
  raw_score: 0,
  normalized_score: 0,
  evidence_count: 0,
  matched_field_count: 0,
  supporting_field_count: 0,
  matched_hints: [],
  field_scores: {
    system: 0,
    context: 0,
    problem: 0,
    observed_behavior: 0,
    expected_behavior: 0,
    trigger: 0,
    signals: 0
  },
  conflict_penalty: 0
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasUncertaintyLanguage(input: IssueInput): boolean {
  const haystack = normalizeText(
    [
      input.system,
      input.context,
      input.problem,
      input.observed_behavior,
      input.expected_behavior,
      input.trigger,
      input.signals.join(" ")
    ].join(" ")
  );

  const uncertaintyPhrases = [
    "hard to pin down",
    "consistent enough to pin down",
    "unclear",
    "mixed evidence",
    "inconsistent reports",
    "conflicting reports",
    "not enough to tell",
    "not consistent enough"
  ];

  return uncertaintyPhrases.some((phrase) => haystack.includes(normalizeText(phrase)));
}

function classifyWithConfidence(input: IssueInput) {
  const scored = RULES.map((rule) => {
    const result = scoreRule(input, rule);
    return {
      failure_class: rule.failure_class,
      ...result
    };
  }).sort((left, right) => right.raw_score - left.raw_score);

  const top = scored[0];
  const second = scored[1];
  const strongContenders = scored
    .filter((item) => item.raw_score > 0 && item.raw_score >= top.raw_score * 0.6)
    .map((item) => item.failure_class);
  const closeConflict =
    second.raw_score > 0 &&
    top.raw_score - second.raw_score < 1.35 &&
    second.raw_score / Math.max(top.raw_score, 0.001) > 0.78;
  const thinEvidence = top.evidence_count < 2 || top.matched_field_count < 2;
  const weakEvidence =
    top.raw_score < 3.2 || top.evidence_count === 0 || top.normalized_score < 0.28;
  const mixedEvidence =
    closeConflict ||
    strongContenders.length >= 3 ||
    (second.raw_score > 0 &&
      second.raw_score / Math.max(top.raw_score, 0.001) > 0.68 &&
      thinEvidence);
  const uncertaintyFlag = hasUncertaintyLanguage(input);

  const forcedOther =
    weakEvidence ||
    (mixedEvidence && (thinEvidence || top.raw_score < 6.4 || uncertaintyFlag)) ||
    (uncertaintyFlag && second.raw_score > 0 && top.raw_score < 9.5);
  const chosenClass: FailureClass = forcedOther ? "OTHER" : top.failure_class;
  const confidenceComputation = computeConfidence({
    topScore: top.raw_score,
    secondScore: second.raw_score,
    evidenceCount: top.evidence_count,
    normalizedScore: top.normalized_score,
    matchedFieldCount: top.matched_field_count,
    supportingFieldCount: top.supporting_field_count,
    runnerUpClass: second.failure_class,
    strongContenders,
    forcedOther
  });
  const ambiguityStatus: AmbiguityStatus = weakEvidence
    ? "insufficient"
    : forcedOther || strongContenders.length >= 3 || closeConflict || uncertaintyFlag
      ? "mixed"
      : second.raw_score > 0 &&
          (second.raw_score / Math.max(top.raw_score, 0.001) > 0.55 ||
            top.evidence_count < 3 ||
            top.matched_field_count < 3)
        ? "leaning"
        : "clear";
  const competingClasses = scored
    .filter(
      (item) =>
        item.raw_score > 0 &&
        item.failure_class !== chosenClass &&
        item.raw_score >= top.raw_score * 0.45
    )
    .map((item) => item.failure_class)
    .slice(0, 3);

  return {
    scored,
    top,
    second,
    chosenClass,
    confidence: confidenceComputation.confidence,
    confidenceDetails: confidenceComputation.details,
    forcedOther,
    closeConflict,
    ambiguityStatus,
    competingClasses
  };
}

function buildSummary(failureClass: FailureClass, matchedSignals: string[]): string {
  switch (failureClass) {
    case "STATE_MISMATCH":
      return "Different parts of the system likely disagree about the current state after the same event.";
    case "RETRY_DRIFT":
      return "Repeated attempts likely replayed the same intent and pushed behavior away from the expected single outcome.";
    case "TOOL_LOOP":
      return "The system appears stuck repeating the same tool or step instead of making forward progress.";
    case "STALE_CACHE":
      return "The behavior points to stale or lagging read data rather than a fresh source-of-truth view.";
    case "OUTPUT_MISMATCH":
      return "The output likely looks acceptable on the surface but misses the real requirement.";
    case "CONFIG_DESYNC":
      return "Different environments or runtime settings likely disagree about configuration or version state.";
    default:
      if (matchedSignals.length > 0) {
        return `The evidence is mixed across patterns, with signals such as ${matchedSignals.slice(0, 2).join(", ")}.`;
      }
      return "The current evidence does not strongly fit one of the known diagnostic classes.";
  }
}

function buildRootCause(failureClass: FailureClass): string {
  switch (failureClass) {
    case "STATE_MISMATCH":
      return "A state change likely succeeded in one layer, but a downstream check or view kept reading older or unsynced state.";
    case "RETRY_DRIFT":
      return "Retries or replays likely crossed a weak deduplication boundary, so the same intent was applied more than once.";
    case "TOOL_LOOP":
      return "A planner or orchestration rule likely keeps selecting the same action after soft failure without a strong exit condition.";
    case "STALE_CACHE":
      return "A cached, replicated, or delayed read path is likely serving older information than the source of truth.";
    case "OUTPUT_MISMATCH":
      return "The system likely optimized for a proxy of correctness, such as shape or syntax, instead of the real task goal.";
    case "CONFIG_DESYNC":
      return "Runtime behavior likely differs because one environment, version, or flag set does not match another.";
    default:
      return "The current report suggests a real problem, but the evidence is not specific enough to isolate one known failure pattern with confidence.";
  }
}

function buildCauseEffectChain(failureClass: FailureClass): string[] {
  switch (failureClass) {
    case "STATE_MISMATCH":
      return [
        "A trigger updates or approves a state transition.",
        "One layer records the new state, but another decision point still observes older state.",
        "The user sees contradictory behavior: the system says one thing happened but enforces another."
      ];
    case "RETRY_DRIFT":
      return [
        "An action is attempted and then retried or replayed.",
        "The repeated attempt is not treated as the same intent strongly enough.",
        "Duplicate or divergent side effects accumulate and the final result drifts from expectations."
      ];
    case "TOOL_LOOP":
      return [
        "A planner or automation step encounters a soft failure or ambiguous outcome.",
        "The next decision selects the same tool or step again instead of changing strategy or stopping.",
        "The system burns cycles with little progress and repeats the same behavior."
      ];
    case "STALE_CACHE":
      return [
        "Fresh data is written or becomes available in one layer.",
        "A cached or delayed read path continues serving older data.",
        "Users see outdated behavior until refresh, expiry, or restart forces a fresher read."
      ];
    case "OUTPUT_MISMATCH":
      return [
        "The system generates an output artifact that looks structurally acceptable.",
        "The generation process tracks a proxy for success rather than the real acceptance criteria.",
        "The result appears valid but still fails the actual task."
      ];
    case "CONFIG_DESYNC":
      return [
        "A workflow runs under different environments, versions, or flag sets.",
        "Behavior diverges because the effective runtime configuration is not aligned.",
        "The issue appears only in some surfaces, creating inconsistent results across environments."
      ];
    default:
      return [
        "A real failure signal is present.",
        "The available evidence spans multiple patterns or remains too vague.",
        "More precise symptoms are needed before a class can be chosen confidently."
      ];
  }
}

function buildFixDirection(failureClass: FailureClass): string {
  switch (failureClass) {
    case "STATE_MISMATCH":
      return "Focus next on whether displayed state and decision-making state diverge after the same update.";
    case "RETRY_DRIFT":
      return "Focus next on whether repeated attempts are being interpreted as new intents instead of the same intent.";
    case "TOOL_LOOP":
      return "Focus next on why repetition continues after the same action stops producing new information.";
    case "STALE_CACHE":
      return "Focus next on where fresh writes and user-visible reads may be separated by stale or delayed data.";
    case "OUTPUT_MISMATCH":
      return "Focus next on whether the system is optimizing for surface validity instead of actual task fit.";
    case "CONFIG_DESYNC":
      return "Focus next on whether environments are applying materially different settings, versions, or flags.";
    default:
      return "Focus next on collecting a narrower reproduction before choosing a specific investigation path.";
  }
}

function buildRegressionCheck(failureClass: FailureClass): string {
  switch (failureClass) {
    case "STATE_MISMATCH":
      return "Confirm the same event no longer produces a contradictory 'updated here, blocked there' outcome.";
    case "RETRY_DRIFT":
      return "Confirm repeated delivery of the same intent no longer creates duplicate or drifting outcomes.";
    case "TOOL_LOOP":
      return "Confirm repeated soft-failure scenarios no longer produce the same action over and over without progress.";
    case "STALE_CACHE":
      return "Confirm the same change becomes visible consistently without relying on refresh, restart, or later catch-up.";
    case "OUTPUT_MISMATCH":
      return "Confirm the same task set now satisfies intent, not just surface shape or syntax.";
    case "CONFIG_DESYNC":
      return "Confirm the same scenario now behaves consistently across the surfaces that previously diverged.";
    default:
      return "Confirm the next reproduction yields clearer evidence instead of the same mixed or weak signal set.";
  }
}

function buildNotes(params: {
  failureClass: FailureClass;
  topClass: FailureClass;
  secondClass: FailureClass;
  ambiguityStatus: AmbiguityStatus;
  forcedOther: boolean;
  closeConflict: boolean;
}): string {
  const { failureClass, topClass, secondClass, ambiguityStatus, forcedOther, closeConflict } =
    params;

  if (forcedOther) {
    return `Evidence pointed toward ${topClass}, but the tool held the result at OTHER because the signal was too weak or too mixed.`;
  }

  if (closeConflict) {
    return `The result leans toward ${failureClass}, but ${secondClass} also stayed close, so treat this as directional rather than definitive.`;
  }

  if (ambiguityStatus === "leaning") {
    return `The result leans toward ${failureClass}, but competing evidence is still present.`;
  }

  if (ambiguityStatus === "insufficient") {
    return `Evidence is present, but not broad enough yet to justify a stronger claim.`;
  }

  return "";
}

export function analyzeIssue(input: IssueInput): AnalysisOutput {
  const {
    scored,
    top,
    second,
    chosenClass,
    confidence,
    confidenceDetails,
    forcedOther,
    closeConflict,
    ambiguityStatus,
    competingClasses
  } = classifyWithConfidence(input);

  const selectedSignals = forcedOther ? top.matched_signals.slice(0, 3) : top.matched_signals;
  const scoreBreakdown = scored.reduce<Record<FailureClass, ScoreBreakdown>>(
    (accumulator, item) => {
      accumulator[item.failure_class] = {
        ...item.breakdown,
        conflict_penalty:
          item.failure_class === top.failure_class && closeConflict ? 0.15 : 0
      };
      return accumulator;
    },
    {
      OTHER: {
        ...OTHER_BREAKDOWN,
        raw_score: forcedOther ? top.raw_score : 0,
        normalized_score: forcedOther ? top.normalized_score : 0,
        evidence_count: forcedOther ? top.evidence_count : 0,
        matched_field_count: forcedOther ? top.matched_field_count : 0,
        supporting_field_count: forcedOther ? top.supporting_field_count : 0,
        matched_hints: forcedOther ? top.breakdown.matched_hints : [],
        field_scores: forcedOther ? top.breakdown.field_scores : OTHER_BREAKDOWN.field_scores,
        conflict_penalty: forcedOther && closeConflict ? 0.2 : 0
      }
    } as Record<FailureClass, ScoreBreakdown>
  );

  const metadata = metadataForClass(chosenClass);

  return {
    failure_class: chosenClass,
    summary: buildSummary(chosenClass, selectedSignals),
    root_cause: buildRootCause(chosenClass),
    cause_effect_chain: buildCauseEffectChain(chosenClass),
    confidence,
    runner_up_class: second.failure_class,
    ambiguity: {
      status: ambiguityStatus,
      competing_classes: competingClasses,
      forced_other: forcedOther
    },
    confidence_details: confidenceDetails,
    fix_direction: buildFixDirection(chosenClass),
    regression_check: buildRegressionCheck(chosenClass),
    matched_signals: selectedSignals,
    notes:
      buildNotes({
        failureClass: chosenClass,
        topClass: top.failure_class,
        secondClass: second.failure_class,
        ambiguityStatus,
        forcedOther,
        closeConflict
      }) || `Investigation focus: ${metadata.investigation_focus}`,
    score_breakdown: scoreBreakdown
  };
}
