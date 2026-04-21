import {
  ConfidenceBand,
  ConfidenceDetails,
  FailureClass,
  IssueField,
  IssueInput,
  RuleDefinition,
  RuleHint,
  ScoreBreakdown
} from "./types";

export const FIELD_WEIGHTS: Record<IssueField, number> = {
  system: 0.4,
  context: 0.8,
  problem: 1.4,
  observed_behavior: 1.3,
  expected_behavior: 0.9,
  trigger: 1.1,
  signals: 1.5
};

const DEFAULT_FIELDS: IssueField[] = [
  "problem",
  "observed_behavior",
  "expected_behavior",
  "trigger",
  "signals",
  "context",
  "system"
];

interface SupportProfile {
  strong_phrases?: string[];
  support_groups?: string[][];
  min_group_matches?: number;
  fields?: IssueField[];
}

const SUPPORT_PROFILES: Partial<Record<Exclude<FailureClass, "OTHER">, SupportProfile>> = {
  STATE_MISMATCH: {
    strong_phrases: [
      "feature gate",
      "route authorization",
      "protected routes",
      "decision state",
      "authorization state",
      "old plan is in force",
      "still behaves like the old",
      "one layer shows the new state",
      "another still enforces the old state"
    ],
    support_groups: [
      [
        "updated",
        "current",
        "active",
        "approved",
        "restored",
        "authenticated",
        "logged in",
        "session",
        "premium",
        "entitlement",
        "upgrade"
      ],
      [
        "blocked",
        "denied",
        "gated",
        "logged out",
        "old",
        "still",
        "enforces",
        "deny",
        "access"
      ],
      [
        "ui",
        "page",
        "badge",
        "feature gate",
        "authorization",
        "decision",
        "state",
        "layer",
        "route"
      ]
    ],
    min_group_matches: 2,
    fields: ["context", "problem", "observed_behavior", "expected_behavior", "signals"]
  },
  STALE_CACHE: {
    strong_phrases: [
      "write path",
      "read path",
      "later propagation",
      "hard refresh",
      "eventually catches up",
      "stale read path",
      "user visible reads stay old"
    ],
    support_groups: [
      ["save", "saved", "write", "update", "updated", "change", "editor", "audit"],
      ["success", "succeeds", "succeeded", "confirmed", "applied", "completed"],
      ["old", "stale", "outdated", "previous", "yesterday", "still"],
      [
        "read",
        "reads",
        "visible",
        "profile",
        "avatar",
        "header",
        "page",
        "dashboard",
        "cards"
      ],
      [
        "refresh",
        "later",
        "eventually",
        "catch up",
        "restart",
        "propagation",
        "lag",
        "relogin"
      ]
    ],
    min_group_matches: 2,
    fields: ["context", "problem", "observed_behavior", "expected_behavior", "signals"]
  },
  CONFIG_DESYNC: {
    strong_phrases: [
      "same build works locally",
      "deployed container",
      "effective runtime settings",
      "different runtime and flag combination",
      "different env and runtime setting"
    ],
    support_groups: [
      ["local", "locally", "developer", "dev", "development"],
      ["prod", "production", "deployed", "deployment", "container", "release"],
      ["env", "environment", "runtime", "flag", "version", "config", "setting", "variable"],
      ["works", "passes", "fails", "denies", "diverges", "different", "older", "mismatch"]
    ],
    min_group_matches: 2,
    fields: ["context", "problem", "observed_behavior", "expected_behavior", "trigger", "signals"]
  }
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(value: string): string[] {
  const normalized = normalizeText(value);
  return normalized.length > 0 ? normalized.split(" ") : [];
}

function orderedPhraseMatch(textTokens: string[], phraseTokens: string[]): boolean {
  if (phraseTokens.length === 0 || textTokens.length < phraseTokens.length) {
    return false;
  }

  let phraseIndex = 0;
  let lastMatchIndex = -1;
  const maxGap = 2;

  for (let textIndex = 0; textIndex < textTokens.length; textIndex += 1) {
    if (textTokens[textIndex] !== phraseTokens[phraseIndex]) {
      continue;
    }

    if (lastMatchIndex >= 0 && textIndex - lastMatchIndex - 1 > maxGap) {
      phraseIndex = 0;
      lastMatchIndex = -1;
      if (textTokens[textIndex] !== phraseTokens[0]) {
        continue;
      }
    }

    lastMatchIndex = textIndex;
    phraseIndex += 1;

    if (phraseIndex === phraseTokens.length) {
      return true;
    }
  }

  return false;
}

function phraseMatch(text: string, phrases: string[]): boolean {
  const textTokens = tokenize(text);
  return phrases.some((phrase) => {
    const normalizedPhrase = normalizeText(phrase);
    if (text.includes(normalizedPhrase)) {
      return true;
    }

    return orderedPhraseMatch(textTokens, tokenize(phrase));
  });
}

function allTermsMatch(text: string, terms: string[]): boolean {
  return terms.every((term) => text.includes(normalizeText(term)));
}

function anyTermsMatch(text: string, terms: string[]): boolean {
  return terms.some((term) => text.includes(normalizeText(term)));
}

function hintMatches(text: string, hint: RuleHint): boolean {
  if (text.length === 0) {
    return false;
  }

  if (hint.phrases && phraseMatch(text, hint.phrases)) {
    return true;
  }

  if (hint.all_terms && allTermsMatch(text, hint.all_terms)) {
    return true;
  }

  if (hint.any_terms && anyTermsMatch(text, hint.any_terms)) {
    return true;
  }

  return false;
}

function buildFieldMap(input: IssueInput): Record<IssueField, string> {
  return {
    system: normalizeText(input.system),
    context: normalizeText(input.context),
    problem: normalizeText(input.problem),
    observed_behavior: normalizeText(input.observed_behavior),
    expected_behavior: normalizeText(input.expected_behavior),
    trigger: normalizeText(input.trigger),
    signals: normalizeText(input.signals.join(" "))
  };
}

function countMatchedSupportGroups(text: string, groups: string[][]): number {
  return groups.filter((group) => anyTermsMatch(text, group)).length;
}

function deriveSupportingFieldCount(
  rule: RuleDefinition,
  fieldMap: Record<IssueField, string>,
  directMatchedFields: Set<IssueField>,
  evidenceCount: number,
  rawScore: number
): number {
  const profile = SUPPORT_PROFILES[rule.failure_class];

  if (!profile || evidenceCount < 2 || rawScore < 5.5) {
    return directMatchedFields.size;
  }

  const supportingFields = new Set<IssueField>(directMatchedFields);
  const allowedFields = profile.fields ?? DEFAULT_FIELDS;

  for (const field of allowedFields) {
    const text = fieldMap[field];

    if (text.length === 0 || supportingFields.has(field)) {
      continue;
    }

    const strongPhraseHit =
      profile.strong_phrases && phraseMatch(text, profile.strong_phrases)
        ? 1
        : 0;
    const supportGroupHits = profile.support_groups
      ? countMatchedSupportGroups(text, profile.support_groups)
      : 0;
    const minGroupMatches = profile.min_group_matches ?? 2;

    if (strongPhraseHit > 0 || supportGroupHits >= minGroupMatches) {
      supportingFields.add(field);
    }
  }

  return supportingFields.size;
}

export interface RuleScore {
  raw_score: number;
  normalized_score: number;
  evidence_count: number;
  matched_field_count: number;
  supporting_field_count: number;
  matched_signals: string[];
  breakdown: ScoreBreakdown;
}

export function scoreRule(input: IssueInput, rule: RuleDefinition): RuleScore {
  const fieldMap = buildFieldMap(input);
  const fieldScores: Record<IssueField, number> = {
    system: 0,
    context: 0,
    problem: 0,
    observed_behavior: 0,
    expected_behavior: 0,
    trigger: 0,
    signals: 0
  };
  const matchedSignals = new Set<string>();
  const matchedHints: string[] = [];
  const directMatchedFields = new Set<IssueField>();

  let rawScore = 0;
  let evidenceCount = 0;

  for (const hint of rule.hints) {
    const fields = hint.fields ?? DEFAULT_FIELDS;
    const matchedFields = fields.filter((field) => hintMatches(fieldMap[field], hint));

    if (matchedFields.length === 0) {
      continue;
    }

    evidenceCount += 1;
    matchedSignals.add(hint.label);
    matchedFields.forEach((field) => directMatchedFields.add(field));

    const sortedFields = [...matchedFields].sort(
      (left, right) => FIELD_WEIGHTS[right] - FIELD_WEIGHTS[left]
    );

    let hintContribution = 0;
    sortedFields.forEach((field, index) => {
      const multiplier = index === 0 ? 1 : 0.35;
      const contribution = hint.weight * FIELD_WEIGHTS[field] * multiplier;
      fieldScores[field] += contribution;
      hintContribution += contribution;
    });

    rawScore += hintContribution;
    matchedHints.push(`${hint.label} [${sortedFields.join(", ")}]`);
  }

  if (evidenceCount > 1) {
    rawScore += Math.min(1.8, (evidenceCount - 1) * 0.45);
  }

  const normalizedScore = Math.min(1, rawScore / rule.confidence_anchor);
  const matchedFieldCount = directMatchedFields.size;
  const supportingFieldCount = deriveSupportingFieldCount(
    rule,
    fieldMap,
    directMatchedFields,
    evidenceCount,
    rawScore
  );
  const roundedRaw = Number(rawScore.toFixed(3));
  const roundedNormalized = Number(normalizedScore.toFixed(3));

  return {
    raw_score: roundedRaw,
    normalized_score: roundedNormalized,
    evidence_count: evidenceCount,
    matched_field_count: matchedFieldCount,
    supporting_field_count: supportingFieldCount,
    matched_signals: [...matchedSignals],
    breakdown: {
      failure_class: rule.failure_class,
      raw_score: roundedRaw,
      normalized_score: roundedNormalized,
      evidence_count: evidenceCount,
      matched_field_count: matchedFieldCount,
      supporting_field_count: supportingFieldCount,
      matched_hints: matchedHints,
      field_scores: {
        system: Number(fieldScores.system.toFixed(3)),
        context: Number(fieldScores.context.toFixed(3)),
        problem: Number(fieldScores.problem.toFixed(3)),
        observed_behavior: Number(fieldScores.observed_behavior.toFixed(3)),
        expected_behavior: Number(fieldScores.expected_behavior.toFixed(3)),
        trigger: Number(fieldScores.trigger.toFixed(3)),
        signals: Number(fieldScores.signals.toFixed(3))
      },
      conflict_penalty: 0
    }
  };
}

interface ConfidenceComputation {
  confidence: number;
  details: ConfidenceDetails;
}

function confidenceBand(confidence: number): ConfidenceBand {
  if (confidence >= 0.78) {
    return "high";
  }

  if (confidence >= 0.55) {
    return "moderate";
  }

  return "low";
}

export function computeConfidence(params: {
  topScore: number;
  secondScore: number;
  evidenceCount: number;
  normalizedScore: number;
  matchedFieldCount: number;
  supportingFieldCount: number;
  runnerUpClass: FailureClass;
  strongContenders: FailureClass[];
  forcedOther: boolean;
}): ConfidenceComputation {
  const {
    topScore,
    secondScore,
    evidenceCount,
    normalizedScore,
    matchedFieldCount,
    supportingFieldCount,
    runnerUpClass,
    strongContenders,
    forcedOther
  } = params;
  const gap = Math.max(0, topScore - secondScore);
  const conflictRatio = topScore <= 0 ? 1 : secondScore / topScore;
  const effectiveFieldBreadthCount =
    forcedOther || conflictRatio > 0.55 || strongContenders.length >= 2
      ? matchedFieldCount
      : Math.max(matchedFieldCount, supportingFieldCount);

  const evidenceCap =
    evidenceCount >= 4 ? 0.93 : evidenceCount === 3 ? 0.84 : evidenceCount === 2 ? 0.72 : 0.55;
  const ambiguityCap =
    strongContenders.length >= 3
      ? 0.58
      : conflictRatio > 0.8
        ? 0.62
        : conflictRatio > 0.65
          ? 0.72
          : gap >= 4
            ? 0.92
            : 0.82;
  const strengthCap = topScore >= 8 ? 0.92 : topScore >= 6 ? 0.8 : topScore >= 4 ? 0.66 : 0.42;
  const fieldDiversityCap =
    effectiveFieldBreadthCount >= 4
      ? 0.92
      : effectiveFieldBreadthCount === 3
        ? 0.84
        : effectiveFieldBreadthCount === 2
          ? 0.74
          : effectiveFieldBreadthCount === 1
            ? 0.58
            : 0.25;
  const forcedOtherCap = forcedOther ? (topScore > 0 ? 0.46 : 0.25) : null;
  const breadthBoost =
    effectiveFieldBreadthCount > matchedFieldCount &&
    !forcedOther &&
    conflictRatio <= 0.55 &&
    strongContenders.length === 1
      ? Math.min(
          0.06,
          (effectiveFieldBreadthCount - matchedFieldCount) * 0.02 +
            (evidenceCount >= 4 ? 0.01 : 0)
        )
      : 0;

  const baseConfidence =
    0.18 + normalizedScore * 0.56 + Math.min(0.1, gap * 0.025) + breadthBoost;
  let confidence = Math.min(
    baseConfidence,
    evidenceCap,
    strengthCap,
    ambiguityCap,
    fieldDiversityCap,
    forcedOtherCap ?? 1
  );

  const penalties: string[] = [];

  if (conflictRatio > 0.8) {
    confidence *= 0.84;
    penalties.push(`runner-up ${runnerUpClass} stayed very close to the top score`);
  } else if (conflictRatio > 0.65) {
    confidence *= 0.91;
    penalties.push(`runner-up ${runnerUpClass} remained materially competitive`);
  }

  if (effectiveFieldBreadthCount === 1 && evidenceCount > 0) {
    confidence *= 0.9;
    penalties.push("most evidence came from a single input field");
  } else if (
    supportingFieldCount > matchedFieldCount &&
    effectiveFieldBreadthCount > matchedFieldCount
  ) {
    penalties.push(
      `narrative support expanded field breadth from ${matchedFieldCount} direct field${matchedFieldCount === 1 ? "" : "s"} to ${effectiveFieldBreadthCount}`
    );
  }

  if (strongContenders.length >= 3) {
    confidence *= 0.9;
    penalties.push("multiple classes remained plausible");
  }

  if (forcedOther) {
    penalties.push("the classifier held the result at OTHER instead of overstating certainty");
  }

  const finalConfidence = Number(Math.max(0.05, Math.min(0.95, confidence)).toFixed(2));
  const rationale = [
    supportingFieldCount > matchedFieldCount && effectiveFieldBreadthCount > matchedFieldCount
      ? `${evidenceCount} hint${evidenceCount === 1 ? "" : "s"} matched across ${matchedFieldCount} direct field${matchedFieldCount === 1 ? "" : "s"}, with supporting narrative evidence across ${effectiveFieldBreadthCount} fields.`
      : `${evidenceCount} hint${evidenceCount === 1 ? "" : "s"} matched across ${matchedFieldCount} input field${matchedFieldCount === 1 ? "" : "s"}.`,
    breadthBoost > 0
      ? "Clear multi-field narrative support raised the base confidence without changing ambiguity handling."
      : "No extra narrative breadth boost was applied to the base confidence.",
    secondScore > 0
      ? `Runner-up ${runnerUpClass} scored ${secondScore.toFixed(2)} against ${topScore.toFixed(2)} for the leader.`
      : "No runner-up class accumulated material evidence.",
    "Confidence is capped by evidence strength, evidence breadth, and ambiguity pressure instead of raw score alone."
  ];

  return {
    confidence: finalConfidence,
    details: {
      band: confidenceBand(finalConfidence),
      base_confidence: Number(baseConfidence.toFixed(3)),
      top_raw_score: Number(topScore.toFixed(3)),
      top_normalized_score: Number(normalizedScore.toFixed(3)),
      runner_up_class: runnerUpClass,
      runner_up_raw_score: Number(secondScore.toFixed(3)),
      score_gap: Number(gap.toFixed(3)),
      evidence_count: evidenceCount,
      matched_field_count: matchedFieldCount,
      supporting_field_count: supportingFieldCount,
      field_breadth_count_used: effectiveFieldBreadthCount,
      strong_contenders: strongContenders,
      caps: {
        evidence_cap: evidenceCap,
        strength_cap: strengthCap,
        ambiguity_cap: ambiguityCap,
        field_diversity_cap: fieldDiversityCap,
        forced_other_cap: forcedOtherCap
      },
      penalties,
      rationale
    }
  };
}
