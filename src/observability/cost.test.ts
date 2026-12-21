import { describe, expect, it } from "vitest";
import { costUsd } from "./cost";

const NOTHING = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };
const MILLION = 1_000_000;

describe("costUsd", () => {
  it.each([
    ["inputTokens", 0.1],
    ["cacheReadTokens", 0.01],
    ["cacheWriteTokens", 0.125],
    ["outputTokens", 0.5],
  ])("charges %s at its own price", (kind, price) => {
    expect(costUsd("claude-haiku-5-5", { ...NOTHING, [kind]: MILLION })).toBeCloseTo(price, 10);
  });

  it("adds up the four kinds of tokens of a real-sized turn", () => {
    const usage = { inputTokens: 200, cacheReadTokens: 3_000, cacheWriteTokens: 400, outputTokens: 100 };
    // (20 + 30 + 50 + 50) / 1,000,000
    expect(costUsd("gpt-6-luna", usage)).toBeCloseTo(0.00015, 12);
  });

  it.each(["claude-haiku-5-5-20261015", "gpt-6-luna-2026-10-15"])("accepts the dated name %s", (model) => {
    expect(costUsd(model, { ...NOTHING, inputTokens: MILLION })).toBeCloseTo(0.1, 10);
  });

  it.each(["some-other-model", "gpt-6-luna-pro", ""])("returns null, never 0, for the unknown model %j", (model) => {
    expect(costUsd(model, NOTHING)).toBeNull();
  });
});
