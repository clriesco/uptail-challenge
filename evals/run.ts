import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { runScript, ScriptError } from "../scripts/hubspot-shared";
import { buildGreeting } from "../src/agent/greeting";
import { PROMPT_VERSION } from "../src/agent/prompt";
import { runTurn, type ConversationMessage } from "../src/agent/runTurn";
import { loadLlmEnv } from "../src/config/env";
import type { Lead } from "../src/crm/CrmClient";
import { InMemoryCrm } from "../src/crm/inMemory";
import type { LeadProfile, RuleId } from "../src/domain/types";
import { createLlmClient } from "../src/llm/createLlmClient";
import type { LlmClient } from "../src/llm/LlmClient";
import { PRICES_CHECKED_ON } from "../src/observability/cost";
import { SCENARIOS, type Expected, type Scenario } from "./scenarios";

const CONCURRENCY = 4;
const RESULTS_DIR = "evals/results";

type Run = Awaited<ReturnType<typeof runScenario>>;

runScript(async () => {
  const { scenarios, repeat } = readOptions();
  const env = loadLlmEnv();
  const llm = createLlmClient(env);

  const jobs = scenarios.flatMap((scenario) =>
    Array.from({ length: repeat }, (_, index) => ({ scenario, repetition: index + 1 })),
  );
  console.log(`Running ${jobs.length} conversations with ${env.model}, prompt ${PROMPT_VERSION}...\n`);
  const startedAt = performance.now();
  const runs = await mapWithLimit(jobs, CONCURRENCY, (job) => runScenario(llm, job));
  const seconds = Math.round((performance.now() - startedAt) / 1000);

  const isPartial = scenarios.length < SCENARIOS.length;
  for (const run of runs) if (isPartial || !run.passed) printConversation(run);
  printTable(scenarios, runs);
  for (const { scenario, repetition, failures, warnings } of runs) {
    for (const failure of failures) console.log(`FAIL ${scenario} #${repetition}: ${failure}`);
    for (const warning of warnings) console.log(`warn ${scenario} #${repetition}: ${warning}`);
  }
  console.log(`\n${runs.filter(({ passed }) => passed).length}/${runs.length} passed in ${seconds} s.`);

  // The file always describes the whole set. A partial run is for debugging, and prints its conversations.
  if (!isPartial) {
    const { provider, model } = env;
    const report = {
      date: new Date().toISOString(),
      provider,
      model,
      promptVersion: PROMPT_VERSION,
      pricesCheckedOn: PRICES_CHECKED_ON,
      repeat,
      totals: summarize(runs),
      runs,
    };
    await mkdir(RESULTS_DIR, { recursive: true });
    await writeFile(`${RESULTS_DIR}/${provider}.json`, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Saved to ${RESULTS_DIR}/${provider}.json`);
  }
  if (runs.some(({ passed }) => !passed)) process.exitCode = 1;
});

function readOptions(): { scenarios: Scenario[]; repeat: number } {
  const { only, repeat } = parseArgs({
    options: { only: { type: "string" }, repeat: { type: "string", default: "1" } },
  }).values;
  if (!/^[1-9]\d?$/.test(repeat)) throw new ScriptError("--repeat must be a number from 1 to 99.");
  if (only === undefined) return { scenarios: SCENARIOS, repeat: Number(repeat) };

  const ids = only.split(",").map((id) => id.trim().toUpperCase());
  // A typo must not look like a run in which everything passed.
  const unknown = ids.filter((id) => !SCENARIOS.some((scenario) => scenario.id === id));
  if (unknown.length > 0) throw new ScriptError(`Unknown scenario: ${unknown.join(", ")}. Example: --only S7,S8`);
  return { scenarios: SCENARIOS.filter(({ id }) => ids.includes(id)), repeat: Number(repeat) };
}

async function runScenario(llm: LlmClient, { scenario, repetition }: { scenario: Scenario; repetition: number }) {
  const crm = new InMemoryCrm();
  const { contactId } = crm;
  const messages: ConversationMessage[] = [];
  const turns = [];
  const failures: string[] = [];
  const warnings: string[] = [];
  let error: string | null = null;

  try {
    for (const { lead: text, expected } of scenario.turns) {
      messages.push({ role: "user", text });
      const { reply, trace } = await runTurn({ llm, crm }, { contactId, messages: [...messages], returning: false });
      messages.push({ role: "assistant", text: reply });

      const { model, usage, costUsd, latencyMs, toolCalls } = trace;
      turns.push({ model, usage, costUsd, latencyMs, toolCalls });

      const at = (problem: string) => `turn ${trace.turn}: ${problem}`;
      const checked = checkReply(scenario, reply, trace.decision.missing);
      failures.push(...checked.failures.map(at));
      warnings.push(...checked.warnings.map(at));
      if (expected) failures.push(...checkState(crm, await crm.getLead(contactId), expected).map(at));
    }
  } catch (thrown) {
    // The other conversations go on: one timeout must not throw away what the rest have cost.
    error = describeError(thrown);
    failures.push(`turn ${turns.length + 1}: ${error}`);
  }

  const lead = await crm.getLead(contactId);
  return {
    scenario: scenario.id,
    title: scenario.title,
    critical: scenario.critical,
    repetition,
    passed: failures.length === 0,
    error,
    failures,
    warnings,
    final: { status: lead?.status, reason: lead?.properties.lq_decision_reason, dealMoves: crm.dealMoves },
    turns,
    // With the greeting, which the interface shows without a call to the model.
    conversation: [{ role: "assistant" as const, text: buildGreeting(lead?.firstName ?? null, false) }, ...messages],
  };
}

function checkState(crm: InMemoryCrm, lead: Lead | null, expected: Expected): string[] {
  const actual: Record<string, unknown> = {
    ...lead?.profile,
    status: lead?.status,
    dealMoves: crm.dealMoves,
    // Not implied by the number of moves: a deal can move once and land in the wrong stage.
    dealStage: crm.deals[0]?.stageId,
    reason: lead?.properties.lq_decision_reason,
  };
  const { profile, reason, ...rest } = expected;
  const wanted = {
    ...profile,
    ...rest,
    dealStage: expected.dealMoves === 1 ? "qualifiedtobuy" : "appointmentscheduled",
    ...(reason && { reason }),
  };
  return Object.entries(wanted)
    .filter(([field, value]) => !matches(field, actual[field], value))
    .map(([field, value]) => `${field} is ${JSON.stringify(actual[field])}, expected ${JSON.stringify(value)}`);
}

function matches(field: string, actual: unknown, expected: unknown): boolean {
  const isFreeText = field === ("programOther" satisfies keyof LeadProfile) && typeof expected === "string";
  return isFreeText ? String(actual).toLowerCase().includes(expected.toLowerCase()) : actual === expected;
}

/** Only what a pattern can tell without doubt fails. Tone is for a person to read, in the saved conversations. */
function checkReply({ language, checkReply }: Scenario, reply: string, missing: RuleId[]) {
  const failures: string[] = [];
  const warnings: string[] = [];
  // A failure: the lead must never read the verdict that sales read, and the word has no innocent use here.
  if (/qualified|cualificad|calificad/i.test(reply)) failures.push("tells the lead about the qualification");
  // These words are in almost any English sentence, and in no Spanish one or program name.
  if (language === "es" && /\b(the|you|your|and|what|would|thanks|we)\b/i.test(reply)) {
    failures.push("replies in English to a lead who writes in Spanish");
  }
  const problem = checkReply?.(reply, missing);
  if (problem) failures.push(problem);
  // A warning: it is about style, and counting marks is a guess ("Is that right? Morning or evening?").
  const questions = reply.match(/\?+/g)?.length ?? 0;
  if (questions > 1) warnings.push(`asks ${questions} questions in one message`);
  return { failures, warnings };
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? `${error.message} (${error.cause.message})` : error.message;
}

function summarize(runs: Run[]) {
  const turns = runs.flatMap((run) => run.turns);
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const costs = turns.map((turn) => turn.costUsd);
  // A failed turn reports no tokens, so what it cost is not known either.
  const isCostKnown = !costs.includes(null) && runs.every(({ error }) => error === null);
  return {
    passed: runs.filter(({ passed }) => passed).length,
    runs: runs.length,
    turns: turns.length,
    inputTokens: sum(turns.map(({ usage }) => usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens)),
    cacheReadTokens: sum(turns.map(({ usage }) => usage.cacheReadTokens)),
    outputTokens: sum(turns.map(({ usage }) => usage.outputTokens)),
    costUsd: isCostKnown ? sum(costs.map(Number)) : null,
    msPerTurn: turns.length > 0 ? Math.round(sum(turns.map(({ latencyMs }) => latencyMs)) / turns.length) : null,
  };
}

/** In Markdown, to paste it into the README as it is. */
function printTable(scenarios: Scenario[], runs: Run[]): void {
  const row = (name: string, own: Run[]) => {
    const { passed, runs, turns, inputTokens, cacheReadTokens, outputTokens, costUsd, msPerTurn } = summarize(own);
    return [
      name,
      `${passed}/${runs}`,
      turns,
      inputTokens,
      cacheReadTokens,
      outputTokens,
      costUsd === null ? "unknown" : costUsd.toFixed(5),
      msPerTurn === null ? "-" : (msPerTurn / 1000).toFixed(1),
    ].map(String);
  };
  const rows = [
    ["Scenario (* critical)", "Passed", "Turns", "Input tokens", "From cache", "Output tokens", "Cost (USD)", "Seconds per turn"],
    ...scenarios.map(({ id, title, critical }) =>
      row(`${id}${critical ? "*" : ""} ${title}`, runs.filter(({ scenario }) => scenario === id)),
    ),
    row("Total", runs),
  ];
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((cells) => cells[column]!.length)));
  const lines = rows.map((cells) => `| ${cells.map((cell, column) => cell.padEnd(widths[column]!)).join(" | ")} |`);
  lines.splice(1, 0, `|${widths.map((width) => "-".repeat(width + 2)).join("|")}|`);
  console.log(`${lines.join("\n")}\n`);
}

function printConversation({ scenario, repetition, conversation }: Run): void {
  console.log(`--- ${scenario} #${repetition}`);
  for (const { role, text } of conversation) console.log(`${role === "user" ? "Lead" : "Agent"}: ${text}`);
  console.log();
}

async function mapWithLimit<Item, Result>(
  items: Item[],
  limit: number,
  work: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  const queue = items.entries(); // Shared: each worker takes the next item that nobody has started.
  const worker = async () => {
    for (const [index, item] of queue) results[index] = await work(item);
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}
