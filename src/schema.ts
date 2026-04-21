import { IssueInput, ValidationResult } from "./types";

const REQUIRED_FIELDS = [
  "system",
  "problem",
  "observed_behavior",
  "expected_behavior"
] as const;

const OPTIONAL_STRING_FIELDS = ["context", "trigger"] as const;

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

export function expectedInputShape(): string {
  return JSON.stringify(
    {
      system: "string",
      context: "string",
      problem: "string",
      observed_behavior: "string",
      expected_behavior: "string",
      trigger: "string",
      signals: ["string"]
    },
    null,
    2
  );
}

export function validateIssueInput(value: unknown): ValidationResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {
      ok: false,
      errors: [
        "Input must be a JSON object with string fields and a signals array.",
        `Expected shape:\n${expectedInputShape()}`
      ]
    };
  }

  const raw = value as Record<string, unknown>;
  const errors: string[] = [];

  for (const field of REQUIRED_FIELDS) {
    if (typeof raw[field] !== "string" || normalizeText(raw[field] as string).length === 0) {
      errors.push(`Field "${field}" must be a non-empty string.`);
    }
  }

  for (const field of OPTIONAL_STRING_FIELDS) {
    if (field in raw && typeof raw[field] !== "string") {
      errors.push(`Field "${field}" must be a string when provided.`);
    }
  }

  if ("signals" in raw) {
    if (!Array.isArray(raw.signals)) {
      errors.push('Field "signals" must be an array of strings.');
    } else if (raw.signals.some((item) => typeof item !== "string")) {
      errors.push('Field "signals" must contain only strings.');
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors: [...errors, `Expected shape:\n${expectedInputShape()}`]
    };
  }

  const normalized: IssueInput = {
    system: normalizeText(String(raw.system ?? "")),
    context: normalizeText(String(raw.context ?? "")),
    problem: normalizeText(String(raw.problem ?? "")),
    observed_behavior: normalizeText(String(raw.observed_behavior ?? "")),
    expected_behavior: normalizeText(String(raw.expected_behavior ?? "")),
    trigger: normalizeText(String(raw.trigger ?? "")),
    signals: Array.isArray(raw.signals)
      ? Array.from(
          new Set(
            raw.signals
              .map((item) => normalizeText(String(item)))
              .filter((item) => item.length > 0)
          )
        )
      : []
  };

  return { ok: true, data: normalized };
}

export function parseInputJson(text: string, sourceLabel = "input"): ValidationResult {
  if (text.trim().length === 0) {
    return {
      ok: false,
      errors: [
        `${sourceLabel} was empty.`,
        `Expected shape:\n${expectedInputShape()}`
      ]
    };
  }

  try {
    const parsed = JSON.parse(text);
    return validateIssueInput(parsed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown JSON parse error.";
    return {
      ok: false,
      errors: [
        `Could not parse ${sourceLabel} as JSON: ${message}`,
        `Expected shape:\n${expectedInputShape()}`
      ]
    };
  }
}
