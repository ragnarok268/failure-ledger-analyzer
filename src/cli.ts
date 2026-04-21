import { readFileSync, readdirSync } from "node:fs";
import { Readable, Writable } from "node:stream";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { analyzeIssue } from "./analyzer";
import { formatClassExplanations, formatJsonReport, formatPrettyReport } from "./formatter";
import { parseInputJson, validateIssueInput } from "./schema";
import { AnalysisOutput } from "./types";
import { IssueInput } from "./types";

const USAGE = `Failure Ledger Analyzer

Commands:
  analyze <file> [--json|--both]
  analyze --stdin [--json|--both]
  analyze --interactive [--json|--both]
  explain-classes
  run-fixtures [--json|--both]
`;

type OutputMode = "pretty" | "json" | "both";

async function readAllFromStream(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }

  return Buffer.concat(chunks).toString("utf8");
}

async function promptInteractive(input: Readable, output: Writable): Promise<IssueInput> {
  const cli = createInterface({ input, output });

  try {
    const system = (await cli.question("System: ")).trim();
    const context = (await cli.question("Context: ")).trim();
    const problem = (await cli.question("Problem: ")).trim();
    const observedBehavior = (await cli.question("Observed behavior: ")).trim();
    const expectedBehavior = (await cli.question("Expected behavior: ")).trim();
    const trigger = (await cli.question("Trigger: ")).trim();
    const signals = (await cli.question("Signals (comma-separated): ")).trim();

    const validation = validateIssueInput({
      system,
      context,
      problem,
      observed_behavior: observedBehavior,
      expected_behavior: expectedBehavior,
      trigger,
      signals: signals
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    });

    if (!validation.ok) {
      throw new Error(validation.errors.join("\n"));
    }

    return validation.data;
  } finally {
    cli.close();
  }
}

function printError(error: unknown, stderr: Writable): void {
  const message = error instanceof Error ? error.message : String(error);
  stderr.write(`Error: ${message}\n`);
}

function loadFixturePaths(): string[] {
  const fixtureDir = path.resolve(process.cwd(), "test", "fixtures");
  return readdirSync(fixtureDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => path.resolve(fixtureDir, name));
}

function analyzeJsonText(jsonText: string, sourceLabel: string): AnalysisOutput {
  const parsed = parseInputJson(jsonText, sourceLabel);
  if (!parsed.ok) {
    throw new Error(parsed.errors.join("\n"));
  }

  return analyzeIssue(parsed.data);
}

function parseOutputMode(args: string[]): { mode: OutputMode; remaining: string[] } {
  let mode: OutputMode = "pretty";
  const remaining: string[] = [];

  for (const arg of args) {
    if (arg === "--json") {
      mode = "json";
      continue;
    }

    if (arg === "--both") {
      mode = "both";
      continue;
    }

    remaining.push(arg);
  }

  return { mode, remaining };
}

function renderOutput(result: AnalysisOutput, mode: OutputMode): string {
  if (mode === "json") {
    return formatJsonReport(result);
  }

  if (mode === "both") {
    return `${formatPrettyReport(result)}\n\nJSON:\n${formatJsonReport(result)}`;
  }

  return formatPrettyReport(result);
}

export async function runCli(
  args: string[],
  stdin: Readable = process.stdin,
  stdout: Writable = process.stdout,
  stderr: Writable = process.stderr
): Promise<number> {
  const [command, ...rest] = args;

  if (!command || command === "--help" || command === "-h") {
    stdout.write(`${USAGE}\n`);
    return 0;
  }

  try {
    if (command === "analyze") {
      const { mode, remaining } = parseOutputMode(rest);

      if (remaining[0] === "--stdin") {
        const text = await readAllFromStream(stdin);
        stdout.write(`${renderOutput(analyzeJsonText(text, "stdin"), mode)}\n`);
        return 0;
      }

      if (remaining[0] === "--interactive") {
        const input = await promptInteractive(stdin, stdout);
        stdout.write(`${renderOutput(analyzeIssue(input), mode)}\n`);
        return 0;
      }

      const filePath = remaining[0];
      if (!filePath) {
        throw new Error(`Missing file path.\n\n${USAGE}`);
      }

      const resolvedPath = path.resolve(process.cwd(), filePath);
      const fileText = readFileSync(resolvedPath, "utf8");
      stdout.write(`${renderOutput(analyzeJsonText(fileText, resolvedPath), mode)}\n`);
      return 0;
    }

    if (command === "explain-classes") {
      stdout.write(`${formatClassExplanations()}\n`);
      return 0;
    }

    if (command === "run-fixtures") {
      const { mode } = parseOutputMode(rest);
      const reports = loadFixturePaths().map((fixturePath) => {
        const fileText = readFileSync(fixturePath, "utf8");
        return [
          `=== ${path.basename(fixturePath)} ===`,
          renderOutput(analyzeJsonText(fileText, fixturePath), mode)
        ].join("\n");
      });

      stdout.write(`${reports.join("\n\n")}\n`);
      return 0;
    }

    throw new Error(`Unknown command "${command}".\n\n${USAGE}`);
  } catch (error) {
    printError(error, stderr);
    return 1;
  }
}
