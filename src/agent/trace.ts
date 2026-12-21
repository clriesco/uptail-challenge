import type { CrmCall, CrmProperties, DealView } from "../crm/CrmClient";
import type { Decision, LeadProfile } from "../domain/types";
import type { LlmResponse } from "../llm/LlmClient";

/** Here, and not next to the loop, so that the browser can import them without the prompt or zod. */
export const MAX_LEAD_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 1_000;

/** `changed` means "in this turn". */
export type ContactProperty = { name: string; value: string | null; previous: string | null; changed: boolean };

/** What one turn did, for the panel and the logs. It never holds credentials, the prompt or messages. */
export type TurnTrace = {
  turn: number;
  maxTurns: number;
  model: string;
  promptVersion: string;
  profile: LeadProfile;
  previousProfile: LeadProfile;
  decision: Decision;
  previousStatus: Decision["status"];
  contactProperties: ContactProperty[];
  toolCalls: { args: unknown; valid: boolean; errors?: string[] }[];
  crmCalls: CrmCall[];
  deal: DealView;
  usage: LlmResponse["usage"];
  costUsd: number | null;
  latencyMs: number;
};

export function compareProperties(before: CrmProperties, after: CrmProperties): ContactProperty[] {
  return Object.entries(after).map(([name, value]) => {
    const previous = before[name] ?? null;
    return { name, value, previous, changed: value !== previous };
  });
}
