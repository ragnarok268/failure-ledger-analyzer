export const FAILURE_CLASSES = [
  "STATE_MISMATCH",
  "RETRY_DRIFT",
  "TOOL_LOOP",
  "STALE_CACHE",
  "OUTPUT_MISMATCH",
  "CONFIG_DESYNC",
  "OTHER"
] as const;

export type FailureClass = (typeof FAILURE_CLASSES)[number];

export const SCORABLE_CLASSES = FAILURE_CLASSES.filter(
  (failureClass) => failureClass !== "OTHER"
) as Exclude<FailureClass, "OTHER">[];

export const ISSUE_FIELDS = [
  "system",
  "context",
  "problem",
  "observed_behavior",
  "expected_behavior",
  "trigger",
  "signals"
] as const;

export type IssueField = (typeof ISSUE_FIELDS)[number];

export interface IssueInput {
  system: string;
  context: string;
  problem: string;
  observed_behavior: string;
  expected_behavior: string;
  trigger: string;
  signals: string[];
}

export interface ValidationSuccess {
  ok: true;
  data: IssueInput;
}

export interface ValidationFailure {
  ok: false;
  errors: string[];
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

export interface ClassMetadata {
  failure_class: FailureClass;
  title: string;
  description: string;
  common_hints: string[];
  investigation_focus: string;
}

export interface ScoreBreakdown {
  failure_class: FailureClass;
  raw_score: number;
  normalized_score: number;
  evidence_count: number;
  matched_field_count: number;
  supporting_field_count: number;
  matched_hints: string[];
  field_scores: Record<IssueField, number>;
  conflict_penalty: number;
}

export type ConfidenceBand = "low" | "moderate" | "high";

export type AmbiguityStatus = "clear" | "leaning" | "mixed" | "insufficient";

export interface ConfidenceDetails {
  band: ConfidenceBand;
  base_confidence: number;
  top_raw_score: number;
  top_normalized_score: number;
  runner_up_class: FailureClass;
  runner_up_raw_score: number;
  score_gap: number;
  evidence_count: number;
  matched_field_count: number;
  supporting_field_count: number;
  field_breadth_count_used: number;
  strong_contenders: FailureClass[];
  caps: {
    evidence_cap: number;
    strength_cap: number;
    ambiguity_cap: number;
    field_diversity_cap: number;
    forced_other_cap: number | null;
  };
  penalties: string[];
  rationale: string[];
}

export interface AmbiguityDetails {
  status: AmbiguityStatus;
  competing_classes: FailureClass[];
  forced_other: boolean;
}

export interface AnalysisOutput {
  failure_class: FailureClass;
  summary: string;
  root_cause: string;
  cause_effect_chain: string[];
  confidence: number;
  runner_up_class: FailureClass;
  ambiguity: AmbiguityDetails;
  confidence_details: ConfidenceDetails;
  fix_direction: string;
  regression_check: string;
  matched_signals: string[];
  notes: string;
  score_breakdown: Record<FailureClass, ScoreBreakdown>;
}

export interface RuleHint {
  label: string;
  weight: number;
  fields?: IssueField[];
  phrases?: string[];
  all_terms?: string[];
  any_terms?: string[];
}

export interface RuleDefinition {
  failure_class: Exclude<FailureClass, "OTHER">;
  confidence_anchor: number;
  hints: RuleHint[];
}
