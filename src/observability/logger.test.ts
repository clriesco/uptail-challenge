import { afterEach, expect, it, vi } from "vitest";
import { runTurn, TurnError } from "../agent/runTurn";
import { InMemoryCrm } from "../crm/inMemory";
import { LlmError, type LlmResponse } from "../llm/LlmClient";
import { ScriptedLlm } from "../llm/scripted";
import { logTurn } from "./logger";

const IDS = { conversationId: "c1", contactId: "1" };
const LEAD_MESSAGE = "A message from the lead";

afterEach(() => vi.restoreAllMocks());

const says = (text: string, ...argsOfEachCall: unknown[]): LlmResponse => ({
  text,
  toolCalls: argsOfEachCall.map((args, index) => ({ id: `call_${index}`, name: "update_lead_profile", args })),
  usage: { inputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 20 },
  model: "scripted",
});

/** Runs a real turn, so the test sees whatever a trace may hold, and returns the only line it logged. */
async function logOf(level: "log" | "error", ...script: (LlmResponse | Error)[]): Promise<string> {
  const write = vi.spyOn(console, level).mockImplementation(() => {});
  const outcome = await runTurn(
    { llm: new ScriptedLlm(script), crm: new InMemoryCrm() },
    { contactId: "1", messages: [{ role: "user", text: LEAD_MESSAGE }], returning: false },
  ).then(
    ({ trace }) => trace,
    (error: TurnError) => error,
  );
  logTurn(IDS, outcome);
  expect(write).toHaveBeenCalledOnce();
  return write.mock.calls[0]![0];
}

it("logs a turn as one line, without messages or the lead's name, which the deal's name repeats", async () => {
  const line = await logOf("log", says("A reply from the agent"));
  expect(JSON.parse(line)).toMatchObject({ ...IDS, turn: 1, deal: { result: "not_moved" } });
  expect(line).not.toMatch(/\n|Lucía|A message from the lead|A reply from the agent/);
});

it("keeps which fields changed and the decision, but none of the values the lead gave", async () => {
  const valid = {
    priorStudies: "bachelor",
    program: "data_analytics",
    programOther: null,
    availability: null,
    needsFinancialSupport: null,
    city: "Valencia",
  };
  const line = await logOf("log", says("", { ...valid, phone: "600 000 000" }), says("", valid), says("Ok"));
  expect(JSON.parse(line)).toMatchObject({
    changedFields: ["priorStudies", "program", "city"],
    decision: { status: "in_progress", missing: ["financial_support", "availability"] },
    previousStatus: "in_progress",
    toolCalls: [{ valid: false, errors: [expect.stringContaining("phone")] }, { valid: true }],
  });
  expect(line).not.toMatch(/600 000 000|Valencia|data_analytics|bachelor|"args"|"profile"|"previousProfile"|"value"/);
});

it("logs a failed turn with its code, and without the provider's message", async () => {
  const line = await logOf("error", new LlmError("auth", "Incorrect API key provided: abc***xyz"));
  expect(JSON.parse(line)).toMatchObject({
    ...IDS,
    error: "llm_unavailable",
    saved: false,
    cause: { name: "LlmError", kind: "auth" },
  });
  expect(line).not.toContain("API key");
});
