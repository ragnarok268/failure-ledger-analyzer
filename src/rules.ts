import { readFileSync } from "node:fs";
import path from "node:path";
import { ClassMetadata, FailureClass, RuleDefinition } from "./types";

const FALLBACK_CLASS_METADATA: ClassMetadata[] = [
  {
    failure_class: "STATE_MISMATCH",
    title: "State Mismatch",
    description: "Different components appear to believe different state is true after the same event.",
    common_hints: [
      "accepted but still blocked",
      "shows correct state but behaves like old state",
      "shows logged in but behaves logged out",
      "not synced"
    ],
    investigation_focus: "Focus on whether post-update state is being interpreted consistently across decision and display layers."
  },
  {
    failure_class: "RETRY_DRIFT",
    title: "Retry Drift",
    description: "Retries or replays likely caused the same intent to be applied more than once.",
    common_hints: ["duplicate sends", "replays", "charged twice", "retry divergence"],
    investigation_focus: "Focus on whether repeated attempts are being recognized as the same intent or treated as new work."
  },
  {
    failure_class: "TOOL_LOOP",
    title: "Tool Loop",
    description: "An orchestrator appears stuck repeating the same tool or plan step without meaningful progress.",
    common_hints: ["same tool repeated", "planner stuck", "no progress", "infinite loop"],
    investigation_focus: "Focus on why repetition continues after the same step stops making progress."
  },
  {
    failure_class: "STALE_CACHE",
    title: "Stale Cache",
    description: "A cached or lagging read path is likely serving older data than the source of truth.",
    common_hints: ["old data persists", "refresh delay", "restart fixes temporarily", "cache inconsistency"],
    investigation_focus: "Focus on whether user-visible reads are lagging behind fresher writes."
  },
  {
    failure_class: "OUTPUT_MISMATCH",
    title: "Output Mismatch",
    description: "The produced output looks plausible but does not satisfy the real task or expectation.",
    common_hints: ["looks valid but wrong", "wrong format", "task not satisfied", "missed expectation"],
    investigation_focus: "Focus on whether the output is matching the real task goal or only a surface proxy."
  },
  {
    failure_class: "CONFIG_DESYNC",
    title: "Config Desync",
    description: "Different environments, versions, or flags appear to disagree about configuration.",
    common_hints: ["works locally not prod", "env mismatch", "version mismatch", "flag mismatch"],
    investigation_focus: "Focus on whether environments are applying materially different settings, versions, or flags."
  },
  {
    failure_class: "OTHER",
    title: "Other",
    description: "The evidence does not strongly match one of the current rule-based patterns.",
    common_hints: ["unclear signal", "mixed evidence", "novel failure mode"],
    investigation_focus: "Focus on collecting narrower symptoms before forcing a named class."
  }
];

export const RULES: RuleDefinition[] = [
  {
    failure_class: "STATE_MISMATCH",
    confidence_anchor: 12,
    hints: [
      {
        label: "accepted but still blocked",
        weight: 2.7,
        phrases: [
          "accepted but blocked",
          "payment accepted but blocked",
          "payment accepted but rate limit not cleared",
          "confirmed but still blocked",
          "approved but still denied",
          "restored but still blocked",
          "active again but denied"
        ]
      },
      {
        label: "correct state but old behavior",
        weight: 2.3,
        phrases: [
          "updated but still",
          "shows correct",
          "behaves like old",
          "acts like old",
          "still using old",
          "still reads old",
          "looks restored but acts blocked",
          "still using yesterday",
          "shows logged in but behaves logged out",
          "logged in but behaves logged out",
          "one layer shows the new state while another still enforces the old state"
        ]
      },
      {
        label: "explicit sync mismatch",
        weight: 1.9,
        phrases: [
          "state differs",
          "not synced",
          "out of sync",
          "desynced",
          "state mismatch",
          "auth state not synced across layers",
          "authorization state does not update everywhere",
          "display state and decision state diverge"
        ]
      },
      {
        label: "new status not reflected in gate",
        weight: 1.7,
        all_terms: ["success", "blocked"]
      },
      {
        label: "rate limit or entitlement not cleared",
        weight: 1.8,
        any_terms: ["rate limit not cleared", "entitlement not cleared", "still gated"]
      },
      {
        label: "authenticated presentation but blocked authorization",
        weight: 2.4,
        fields: ["context", "problem", "observed_behavior", "expected_behavior", "signals"],
        phrases: [
          "authenticated but blocked",
          "shows logged in but behaves logged out",
          "logged in but behaves logged out",
          "login succeeds but the app still behaves like the user is not fully signed in",
          "displayed session state and route authorization state",
          "user logs in successfully but authorization state does not update everywhere"
        ]
      },
      {
        label: "session exists but authorization denies",
        weight: 2.2,
        fields: ["problem", "observed_behavior", "expected_behavior", "signals"],
        phrases: [
          "session exists but authorization denies",
          "session is created but authorization denies",
          "session is created and the ui shows the user as logged in but protected routes still deny access",
          "session created but access denied",
          "protected routes still deny access",
          "session exists but route authorization denies"
        ]
      },
      {
        label: "display state and decision state diverge",
        weight: 2,
        fields: ["context", "observed_behavior", "expected_behavior", "signals"],
        phrases: [
          "display state and decision state diverge",
          "auth state not synced across layers",
          "authorization state does not update everywhere",
          "displayed session state and route authorization state should allow dashboard access",
          "one layer shows the new state while another still enforces the old state"
        ]
      }
    ]
  },
  {
    failure_class: "RETRY_DRIFT",
    confidence_anchor: 12,
    hints: [
      {
        label: "duplicate side effects",
        weight: 2.6,
        phrases: [
          "duplicate send",
          "duplicate charge",
          "duplicate trigger",
          "sent twice",
          "charged twice",
          "triggered twice",
          "applied twice"
        ]
      },
      {
        label: "retry or replay language",
        weight: 2.1,
        any_terms: ["retry", "retried", "retries", "replay", "replayed", "ran twice"]
      },
      {
        label: "repeated attempts diverged",
        weight: 1.8,
        phrases: [
          "retries causing divergence",
          "repeated action caused divergence",
          "same request ran twice",
          "repeat request drift",
          "timeout turned into two",
          "webhook replay landed twice"
        ]
      },
      {
        label: "idempotency boundary weakness",
        weight: 1.6,
        any_terms: ["idempotency", "dedupe missing", "deduplication missing"]
      }
    ]
  },
  {
    failure_class: "TOOL_LOOP",
    confidence_anchor: 11,
    hints: [
      {
        label: "same tool repeated",
        weight: 2.7,
        phrases: [
          "same tool",
          "repeats the same tool",
          "same action again",
          "keeps choosing same step",
          "same step again"
        ]
      },
      {
        label: "no progress loop",
        weight: 2.1,
        phrases: ["no progress", "stuck in a loop", "infinite loop", "looping without progress"]
      },
      {
        label: "planner repeatedly chooses identical action",
        weight: 1.9,
        phrases: [
          "planner repeats the same tool",
          "planner keeps circling",
          "reopens the same search tool",
          "same search again"
        ]
      },
      {
        label: "soft failure retried without strategy change",
        weight: 1.6,
        phrases: [
          "keeps retrying the same tool call",
          "repeats after soft failure",
          "one more search",
          "never changes tack"
        ]
      }
    ]
  },
  {
    failure_class: "STALE_CACHE",
    confidence_anchor: 12,
    hints: [
      {
        label: "old data persists",
        weight: 2.5,
        phrases: [
          "old data persists",
          "stale cache",
          "cache inconsistency",
          "shows stale data",
          "refresh delay",
          "snaps back to yesterday"
        ]
      },
      {
        label: "refresh or restart temporarily fixes it",
        weight: 2.2,
        phrases: [
          "restart fixes temporarily",
          "restart fixes it temporarily",
          "hard refresh fixes it",
          "refresh fixes it briefly",
          "restart helps for a while",
          "fresh login fixes it"
        ]
      },
      {
        label: "eventual consistency style lag",
        weight: 1.7,
        phrases: ["after refresh it corrects", "later becomes correct", "eventually catches up"]
      },
      {
        label: "cache-related language",
        weight: 1.5,
        any_terms: ["cache", "cached", "stale", "ttl"]
      }
    ]
  },
  {
    failure_class: "OUTPUT_MISMATCH",
    confidence_anchor: 11,
    hints: [
      {
        label: "valid looking but wrong",
        weight: 2.5,
        phrases: [
          "looks valid but",
          "output looks valid",
          "valid json but wrong",
          "coherent but wrong",
          "superficially correct"
        ]
      },
      {
        label: "does not satisfy task",
        weight: 2.2,
        phrases: [
          "does not satisfy",
          "not what was asked",
          "task not satisfied",
          "failed the actual task",
          "missed the requirement",
          "answers the wrong question",
          "solves the wrong ask"
        ]
      },
      {
        label: "format or structure right intent wrong",
        weight: 1.8,
        phrases: [
          "wrong format",
          "right shape wrong meaning",
          "passed syntax but failed intent",
          "polished but wrong",
          "complete looking but off target"
        ]
      },
      {
        label: "explicit task-fit language",
        weight: 1.5,
        phrases: ["actual task", "task fit", "wrong question", "user decision question"]
      }
    ]
  },
  {
    failure_class: "CONFIG_DESYNC",
    confidence_anchor: 11,
    hints: [
      {
        label: "works locally but not elsewhere",
        weight: 2.7,
        phrases: [
          "works locally not prod",
          "works locally but not prod",
          "works locally but not in prod",
          "works in dev not prod",
          "works in staging but not prod",
          "local only"
        ]
      },
      {
        label: "explicit environment mismatch",
        weight: 2.2,
        phrases: [
          "env mismatch",
          "environment mismatch",
          "deployment inconsistency",
          "configuration drift",
          "config desync"
        ]
      },
      {
        label: "version or flag mismatch",
        weight: 1.9,
        phrases: [
          "version mismatch",
          "flag mismatch",
          "feature flag mismatch",
          "different version",
          "mismatched flag set",
          "different flag set"
        ]
      },
      {
        label: "deployment surface difference",
        weight: 1.7,
        phrases: [
          "production only",
          "staging only",
          "after deployment only",
          "only in prod",
          "only in staging"
        ]
      }
    ]
  }
];

function resolveDataFile(fileName: string): string | null {
  const candidates = [
    path.resolve(process.cwd(), "src", "data", fileName),
    path.resolve(__dirname, "..", "..", "src", "data", fileName)
  ];

  for (const candidate of candidates) {
    try {
      readFileSync(candidate, "utf8");
      return candidate;
    } catch {
      continue;
    }
  }

  return null;
}

export function getClassMetadata(): ClassMetadata[] {
  const filePath = resolveDataFile("pattern_classes.json");

  if (!filePath) {
    return FALLBACK_CLASS_METADATA;
  }

  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as ClassMetadata[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return FALLBACK_CLASS_METADATA;
    }

    const valid = parsed.filter((item) =>
      item &&
      typeof item.failure_class === "string" &&
      typeof item.title === "string" &&
      typeof item.description === "string" &&
      Array.isArray(item.common_hints) &&
      typeof item.investigation_focus === "string"
    );

    return valid.length === FALLBACK_CLASS_METADATA.length ? valid : FALLBACK_CLASS_METADATA;
  } catch {
    return FALLBACK_CLASS_METADATA;
  }
}

export function metadataForClass(failureClass: FailureClass): ClassMetadata {
  return (
    getClassMetadata().find((item) => item.failure_class === failureClass) ??
    FALLBACK_CLASS_METADATA.find((item) => item.failure_class === failureClass) ??
    FALLBACK_CLASS_METADATA[FALLBACK_CLASS_METADATA.length - 1]
  );
}
