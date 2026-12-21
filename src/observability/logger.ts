import type { TurnError } from "../agent/runTurn";
import type { TurnTrace } from "../agent/trace";
import { CrmError } from "../crm/CrmClient";
import type { LeadProfile } from "../domain/types";
import { LlmError } from "../llm/LlmClient";

type TurnIds = { conversationId: string; contactId: string };

/**
 * One JSON line per turn, failed or not. It says what changed and what was decided, never what the lead
 * said: no messages, no field values, no name and no credentials.
 */
export function logTurn(ids: TurnIds, outcome: TurnTrace | TurnError): void {
  const base = { timestamp: new Date().toISOString(), ...ids };
  if (outcome instanceof Error) {
    const { code, saved, cause } = outcome;
    console.error(JSON.stringify({ ...base, error: code, saved, cause: describeCause(cause) }));
    return;
  }
  // Listed one by one, so that a field added to the trace stays out of the logs until someone decides.
  const { profile, previousProfile } = outcome;
  const changedFields = (Object.keys(profile) as (keyof LeadProfile)[]).filter(
    (field) => profile[field] !== previousProfile[field],
  );
  // Sales usually name a deal after the lead.
  const { name: _name, ...deal } = outcome.deal;
  // The arguments are what the lead said, and invalid ones can hold any text. What was wrong is enough.
  const toolCalls = outcome.toolCalls.map(({ args: _args, ...call }) => call);
  const line = {
    ...base,
    turn: outcome.turn,
    maxTurns: outcome.maxTurns,
    model: outcome.model,
    promptVersion: outcome.promptVersion,
    changedFields,
    decision: outcome.decision,
    previousStatus: outcome.previousStatus,
    toolCalls,
    crmCalls: outcome.crmCalls,
    deal,
    usage: outcome.usage,
    costUsd: outcome.costUsd,
    latencyMs: outcome.latencyMs,
  };
  console.log(JSON.stringify(line));
}

/** Without the message: a provider may quote part of the key or of the request in it. */
function describeCause(cause: unknown) {
  if (cause instanceof LlmError) return { name: cause.name, kind: cause.kind };
  if (cause instanceof CrmError) return { name: cause.name, kind: cause.kind, status: cause.status };
  return undefined;
}
