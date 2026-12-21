import type { TurnError } from "../agent/runTurn";
import type { TurnTrace } from "../agent/trace";
import { CrmError } from "../crm/CrmClient";
import { LlmError } from "../llm/LlmClient";

type TurnIds = { conversationId: string; contactId: string };

/** One JSON line per turn, failed or not. It never holds messages, the lead's name or credentials. */
export function logTurn(ids: TurnIds, outcome: TurnTrace | TurnError): void {
  const base = { timestamp: new Date().toISOString(), ...ids };
  if (outcome instanceof Error) {
    const { code, saved, cause } = outcome;
    console.error(JSON.stringify({ ...base, error: code, saved, cause: describeCause(cause) }));
    return;
  }
  // Sales usually name a deal after the lead.
  const { name: _name, ...deal } = outcome.deal;
  // Valid arguments are fields of the CRM. Invalid ones can hold any text, so only what was wrong is kept.
  const toolCalls = outcome.toolCalls.map(({ args, ...call }) => (call.valid ? { args, ...call } : call));
  console.log(JSON.stringify({ ...base, ...outcome, deal, toolCalls }));
}

/** Without the message: a provider may quote part of the key or of the request in it. */
function describeCause(cause: unknown) {
  if (cause instanceof LlmError) return { name: cause.name, kind: cause.kind };
  if (cause instanceof CrmError) return { name: cause.name, kind: cause.kind, status: cause.status };
  return undefined;
}
