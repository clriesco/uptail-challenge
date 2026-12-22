import type { LlmResponse } from "../llm/LlmClient";

type Usage = LlmResponse["usage"];

/** The day the prices below were read on the providers' official pricing pages. */
export const PRICES_CHECKED_ON = "2026-12-22";

/** USD per million tokens. */
const PRICES: Record<string, Record<keyof Usage, number>> = {
  // Cache writes at the default lifetime, 30 minutes.
  "gpt-6-luna": { inputTokens: 0.1, cacheReadTokens: 0.01, cacheWriteTokens: 0.125, outputTokens: 0.5 },
  // Up to 100,000 input tokens per call. The limits on messages keep a conversation far below that.
  "claude-haiku-5-5": { inputTokens: 0.1, cacheReadTokens: 0.01, cacheWriteTokens: 0.125, outputTokens: 0.5 },
  // The judges of the evals.
  "gpt-6.2-sol": { inputTokens: 2, cacheReadTokens: 0.1, cacheWriteTokens: 2.5, outputTokens: 10 },
  "claude-sonnet-5-6": { inputTokens: 2, cacheReadTokens: 0.1, cacheWriteTokens: 2.5, outputTokens: 10 },
};

/** Providers may answer with the dated name of the model that was asked for. */
const DATE_SUFFIX = /-\d{4}-?\d{2}-?\d{2}$/;

/** `null` when the price is not known: a 0 would pass for a free model. */
export function costUsd(model: string, usage: Usage): number | null {
  const prices = PRICES[model.replace(DATE_SUFFIX, "")];
  if (!prices) return null;

  const total =
    usage.inputTokens * prices.inputTokens +
    usage.cacheReadTokens * prices.cacheReadTokens +
    usage.cacheWriteTokens * prices.cacheWriteTokens +
    usage.outputTokens * prices.outputTokens;
  return total / 1_000_000;
}
