import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { analyzeIssue } from "../src/analyzer";
import { parseInputJson } from "../src/schema";
import { FailureClass, IssueInput } from "../src/types";

function loadFixture(name: string): IssueInput {
  const filePath = path.resolve(process.cwd(), "test", "fixtures", `${name}.json`);
  const parsed = parseInputJson(readFileSync(filePath, "utf8"), filePath);

  if (!parsed.ok) {
    throw new Error(parsed.errors.join("\n"));
  }

  return parsed.data;
}

function expectClass(name: string, failureClass: FailureClass, minimumConfidence = 0.55): void {
  const result = analyzeIssue(loadFixture(name));
  assert.equal(result.failure_class, failureClass);
  assert.ok(
    result.confidence >= minimumConfidence,
    `Expected ${failureClass} confidence >= ${minimumConfidence}, got ${result.confidence}`
  );
  assert.ok(result.matched_signals.length > 0, "Expected matched signals to be present.");
}

test("classifies STATE_MISMATCH fixture", () => {
  expectClass("state_mismatch", "STATE_MISMATCH", 0.7);
});

test("classifies RETRY_DRIFT fixture", () => {
  expectClass("retry_drift", "RETRY_DRIFT", 0.65);
});

test("classifies TOOL_LOOP fixture", () => {
  expectClass("tool_loop", "TOOL_LOOP", 0.65);
});

test("classifies STALE_CACHE fixture", () => {
  expectClass("stale_cache", "STALE_CACHE", 0.7);
});

test("classifies OUTPUT_MISMATCH fixture", () => {
  expectClass("output_mismatch", "OUTPUT_MISMATCH", 0.65);
});

test("classifies CONFIG_DESYNC fixture", () => {
  expectClass("config_desync", "CONFIG_DESYNC", 0.7);
});

test("classifies noisy STATE_MISMATCH fixture", () => {
  expectClass("state_mismatch_entitlement_shadow", "STATE_MISMATCH", 0.55);
});

test("classifies auth/session route denial contradiction as STATE_MISMATCH", () => {
  expectClass("auth_session_route_denial", "STATE_MISMATCH", 0.7);
});

test("classifies auth/navbar guard desync as STATE_MISMATCH", () => {
  expectClass("auth_navbar_guard_desync", "STATE_MISMATCH", 0.65);
});

test("classifies session authorization shadow as STATE_MISMATCH", () => {
  expectClass("auth_session_authorization_shadow", "STATE_MISMATCH", 0.65);
});

test("classifies realistic entitlement feature-gate shadow with broader confidence", () => {
  const result = analyzeIssue(loadFixture("state_mismatch_feature_gate_shadow"));

  assert.equal(result.failure_class, "STATE_MISMATCH");
  assert.ok(result.confidence >= 0.78, `Expected stronger confidence, got ${result.confidence}`);
  assert.ok(result.confidence_details.supporting_field_count >= 4);
  assert.ok(
    result.confidence_details.supporting_field_count > result.confidence_details.matched_field_count
  );
});

test("classifies noisy RETRY_DRIFT fixture", () => {
  expectClass("retry_drift_webhook_echo", "RETRY_DRIFT", 0.55);
});

test("classifies noisy TOOL_LOOP fixture", () => {
  expectClass("tool_loop_replan_churn", "TOOL_LOOP", 0.55);
});

test("classifies noisy STALE_CACHE fixture", () => {
  expectClass("stale_cache_profile_shadow", "STALE_CACHE", 0.55);
});

test("classifies realistic delayed profile propagation with broader confidence", () => {
  const result = analyzeIssue(loadFixture("stale_cache_delayed_profile_propagation"));

  assert.equal(result.failure_class, "STALE_CACHE");
  assert.ok(result.confidence >= 0.78, `Expected stronger confidence, got ${result.confidence}`);
  assert.ok(result.confidence_details.supporting_field_count >= 4);
  assert.ok(
    result.confidence_details.supporting_field_count > result.confidence_details.matched_field_count
  );
});

test("classifies noisy OUTPUT_MISMATCH fixture", () => {
  expectClass("output_mismatch_glossy_wrong_answer", "OUTPUT_MISMATCH", 0.55);
});

test("classifies realistic local-vs-prod runtime divergence with broader confidence", () => {
  const result = analyzeIssue(loadFixture("config_desync_local_prod_runtime_gap"));

  assert.equal(result.failure_class, "CONFIG_DESYNC");
  assert.ok(result.confidence >= 0.8, `Expected stronger confidence, got ${result.confidence}`);
  assert.ok(result.confidence_details.supporting_field_count >= 4);
  assert.ok(
    result.confidence_details.supporting_field_count > result.confidence_details.matched_field_count
  );
});

test("classifies an ambiguous cache-vs-state case toward STALE_CACHE with reduced confidence", () => {
  const result = analyzeIssue({
    system: "quota dashboard",
    context: "The write succeeds quickly, but users watch the dashboard for confirmation.",
    problem: "The quota page shows the old value until a hard refresh.",
    observed_behavior:
      "After the update, users still see old data and restarting the service helps for a while, although the write path already says success.",
    expected_behavior: "The new quota should be visible immediately after the update.",
    trigger: "After a successful quota increase.",
    signals: ["old data persists", "restart fixes temporarily", "shows correct after refresh"]
  });

  assert.equal(result.failure_class, "STALE_CACHE");
  assert.ok(result.confidence < 0.85);
  assert.match(result.notes, /directional|focus|stale/i);
  assert.equal(result.ambiguity.status, "leaning");
  assert.equal(result.runner_up_class, "STATE_MISMATCH");
});

test("classifies an ambiguous retry-vs-loop case toward TOOL_LOOP", () => {
  const result = analyzeIssue({
    system: "agent planner",
    context: "A tool produces a soft failure and the planner decides what to do next.",
    problem: "The agent keeps retrying the same tool call and occasionally triggers duplicate external actions.",
    observed_behavior:
      "Logs show the same tool selected again and again with almost no progress while duplicate trigger warnings appear.",
    expected_behavior: "The planner should stop or change strategy before it repeats the same step too many times.",
    trigger: "After a soft tool failure.",
    signals: ["same tool repeated", "no progress", "duplicate trigger"]
  });

  assert.equal(result.failure_class, "TOOL_LOOP");
  assert.ok(result.confidence >= 0.55);
  assert.equal(result.ambiguity.status, "leaning");
});

test("returns OTHER for an unknown pattern", () => {
  const result = analyzeIssue({
    system: "batch worker",
    context: "A long-running job slows down over several hours.",
    problem: "Memory usage grows until the process becomes unstable.",
    observed_behavior: "The system gradually consumes more memory and eventually stalls.",
    expected_behavior: "Memory usage should remain stable during the run.",
    trigger: "During sustained high-volume processing.",
    signals: ["memory growth", "slowdown over time"]
  });

  assert.equal(result.failure_class, "OTHER");
  assert.ok(result.confidence <= 0.46);
  assert.equal(result.ambiguity.status, "insufficient");
  assert.ok(result.matched_signals.length === 0 || result.matched_signals.length <= 3);
});

test("handles noisy wording and still finds STATE_MISMATCH", () => {
  const result = analyzeIssue({
    system: "access service",
    context: "A lifted restriction should take effect immediately.",
    problem:
      "The approval path says the cap lift landed, but the enforcement path keeps acting like yesterday's rulebook is still in charge.",
    observed_behavior:
      "Users can see the new approval status, yet the gate still behaves like the old state and denies the action.",
    expected_behavior: "Approval and enforcement should reflect the same current status.",
    trigger: "Right after the approval event completed.",
    signals: ["behaves like old", "approved but still denied"]
  });

  assert.equal(result.failure_class, "STATE_MISMATCH");
  assert.ok(result.confidence >= 0.6);
});

test("does not over-classify a weak auth issue as STATE_MISMATCH", () => {
  const result = analyzeIssue({
    system: "api-auth",
    context: "A user mentioned a login problem.",
    problem: "Login seems flaky for one customer.",
    observed_behavior: "A request was denied after sign-in, but the report does not say whether the session or authorization state disagreed.",
    expected_behavior: "Login should work reliably.",
    trigger: "Normal sign-in attempt.",
    signals: ["login issue", "access denied"]
  });

  assert.notEqual(result.failure_class, "STATE_MISMATCH");
});

test("holds thin mixed evidence at OTHER instead of forcing a class", () => {
  const result = analyzeIssue({
    system: "multi-surface workflow",
    context: "A report combines inconsistent symptoms from different operators.",
    problem: "After the deployment, one team saw old data while another mentioned duplicate actions.",
    observed_behavior:
      "The dashboard looked behind for a bit, and a separate retry warning mentioned a duplicate trigger, but neither symptom was consistent enough to pin down.",
    expected_behavior: "The workflow should be stable and consistent after the release.",
    trigger: "After a rough deployment window.",
    signals: ["old data persists", "duplicate trigger"]
  });

  assert.equal(result.failure_class, "OTHER");
  assert.equal(result.ambiguity.status, "mixed");
  assert.ok(result.matched_signals.length > 0, "Expected leading-but-not-decisive signals to remain visible.");
});

test("includes transparent confidence details", () => {
  const result = analyzeIssue(loadFixture("state_mismatch"));

  assert.equal(result.confidence_details.runner_up_class, result.runner_up_class);
  assert.ok(result.confidence_details.rationale.length >= 2);
  assert.ok(result.confidence_details.matched_field_count >= 1);
  assert.ok(["low", "moderate", "high"].includes(result.confidence_details.band));
});
