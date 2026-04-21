import { getClassMetadata } from "./rules";
import { AnalysisOutput } from "./types";

function formatPercent(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

function formatCompactList(values: string[]): string {
  return values.length > 0 ? values.join("; ") : "No decisive rule cluster dominated the input.";
}

export function formatPrettyReport(result: AnalysisOutput): string {
  const confidenceLine = `${formatPercent(result.confidence)} (${result.confidence_details.band})`;
  const chain = result.cause_effect_chain.join(" -> ");
  const ambiguityLine =
    result.ambiguity.competing_classes.length > 0
      ? `${result.ambiguity.status}; competing classes: ${result.ambiguity.competing_classes.join(", ")}`
      : result.ambiguity.status;
  const fieldBreadthText =
    result.confidence_details.supporting_field_count > result.confidence_details.matched_field_count &&
    result.confidence_details.field_breadth_count_used > result.confidence_details.matched_field_count
      ? `${result.confidence_details.evidence_count} hints across ${result.confidence_details.matched_field_count} direct fields / ${result.confidence_details.field_breadth_count_used} supporting fields`
      : `${result.confidence_details.evidence_count} hints across ${result.confidence_details.matched_field_count} fields`;
  const scoreLine =
    result.confidence_details.runner_up_raw_score > 0
      ? `${result.failure_class} ${result.confidence_details.top_raw_score.toFixed(2)} vs ${result.runner_up_class} ${result.confidence_details.runner_up_raw_score.toFixed(2)} (gap ${result.confidence_details.score_gap.toFixed(2)}); ${fieldBreadthText}`
      : `${result.failure_class} ${result.confidence_details.top_raw_score.toFixed(2)}; ${fieldBreadthText}`;
  const penaltyLine =
    result.confidence_details.penalties.length > 0
      ? result.confidence_details.penalties.join("; ")
      : "No extra confidence penalties applied.";

  return [
    `Failure class: ${result.failure_class}`,
    `Confidence: ${confidenceLine}`,
    `Summary: ${result.summary}`,
    `Cause: ${result.root_cause}`,
    `Why matched: ${formatCompactList(result.matched_signals)}`,
    `Chain: ${chain}`,
    `Next direction: ${result.fix_direction}`,
    `Regression check: ${result.regression_check}`,
    `Scoring: ${scoreLine}`,
    `Ambiguity: ${ambiguityLine}`,
    `Confidence notes: ${penaltyLine}`,
    `Notes: ${result.notes || "None."}`
  ].join("\n");
}

export function formatJsonReport(result: AnalysisOutput): string {
  return JSON.stringify(result, null, 2);
}

export function formatClassExplanations(): string {
  return getClassMetadata()
    .map((item) =>
      [
        `${item.failure_class} - ${item.title}`,
        item.description,
        `Common hints: ${item.common_hints.join("; ")}`,
        `Investigation focus: ${item.investigation_focus}`
      ].join("\n")
    )
    .join("\n\n");
}
