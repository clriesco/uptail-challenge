import { CrmError, type CrmClient, type DealView, type Lead } from "../crm/CrmClient";
import { evaluate } from "../domain/qualification";
import { LlmError, type ChatMessage, type LlmClient, type LlmRequest } from "../llm/LlmClient";
import { buildGreeting } from "./greeting";
import { buildSystemPrompt, PROMPT_VERSION } from "./prompt";
import { handleUpdateLeadProfile, UPDATE_LEAD_PROFILE } from "./tools";
import { compareProperties, MAX_LEAD_MESSAGES, MAX_MESSAGE_CHARS, type TurnTrace } from "./trace";

const MAX_MODEL_CALLS = 3;
/** Includes reasoning, so it is far above what a two-sentence reply needs. */
const MAX_OUTPUT_TOKENS = 2_048;

const APOLOGY = "Sorry, I got a bit lost there. Could you say that again in other words?";

export type ConversationMessage = { role: "user" | "assistant"; text: string };

export type TurnErrorCode =
  | "invalid_request"
  | "turn_limit"
  | "contact_not_found"
  | "crm_unavailable"
  | "llm_unavailable";

/** The message is safe to show. The technical detail stays in `cause`. */
export class TurnError extends Error {
  override name = "TurnError";

  constructor(
    readonly code: TurnErrorCode,
    message: string,
    /** Whether this turn stored anything before it failed. */
    readonly saved = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** One message from the lead, one reply. The model talks and extracts; this code decides and writes. */
export async function runTurn(
  { llm, crm }: { llm: LlmClient; crm: CrmClient },
  { contactId, messages, returning }: { contactId: string; messages: ConversationMessage[]; returning: boolean },
): Promise<{ reply: string; trace: TurnTrace }> {
  const startedAt = performance.now();
  const turn = checkMessages(messages);
  const initialLead = await readLead(crm, contactId);

  // Built once: within the turn, `messages` only grows and nothing else changes. See buildSystemPrompt.
  const request: LlmRequest = {
    system: buildSystemPrompt(buildGreeting(initialLead.firstName, returning), initialLead.profile),
    messages: messages.map(toChatMessage),
    tools: [UPDATE_LEAD_PROFILE],
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  };

  let lead = initialLead; // Always what the CRM holds.
  let saved = false;
  let isUpToDate = true; // False while the lead has said something that the CRM does not hold.
  let failure: LlmError | null = null;
  let reply = "";
  let model = "";
  const toolCalls: TurnTrace["toolCalls"] = [];
  const usage = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };

  try {
    for (let call = 1; call <= MAX_MODEL_CALLS; call++) {
      const response = await llm.generate(request);
      model = response.model;
      usage.inputTokens += response.usage.inputTokens;
      usage.cacheReadTokens += response.usage.cacheReadTokens;
      usage.cacheWriteTokens += response.usage.cacheWriteTokens;
      usage.outputTokens += response.usage.outputTokens;

      // A model may talk while it calls the tool and add nothing afterwards, so the last text counts.
      reply = response.text.trim() || reply;
      if (response.toolCalls.length === 0) break;

      const { text, providerState } = response;
      request.messages.push({ role: "assistant", text, toolCalls: response.toolCalls, providerState });
      // One by one: each call builds on what the previous one stored.
      for (const toolCall of response.toolCalls) {
        const outcome = await handleUpdateLeadProfile(toolCall, { crm, lead });
        const { result } = outcome;
        lead = outcome.lead;
        saved ||= outcome.wrote;
        isUpToDate = result.saved;
        toolCalls.push(
          "errors" in result
            ? { args: toolCall.args, valid: false, errors: result.errors }
            : { args: toolCall.args, valid: true },
        );
        request.messages.push({ role: "tool", toolCallId: toolCall.id, result });
      }
    }
  } catch (error) {
    if (!(error instanceof LlmError)) throw error;
    failure = error;
    // Nobody has read the lead's last message, and it may be a correction.
    if (toolCalls.length === 0) isUpToDate = false;
  }

  // The only place that moves the deal, once the final status of the turn is known. A deal never goes
  // back by itself, so when in doubt it waits: the next turn asks again, and asking twice is safe.
  const shouldMove = lead.status === "qualified" && isUpToDate;
  const deal = shouldMove ? await moveDeal(crm, lead) : lead.deal;

  if (failure) {
    throw new TurnError("llm_unavailable", "The assistant is not available right now.", saved, { cause: failure });
  }

  return {
    reply: reply || APOLOGY,
    trace: {
      turn,
      maxTurns: MAX_LEAD_MESSAGES,
      model,
      promptVersion: PROMPT_VERSION,
      profile: lead.profile,
      previousProfile: initialLead.profile,
      decision: evaluate(lead.profile),
      previousStatus: initialLead.status,
      contactProperties: compareProperties(initialLead.properties, lead.properties),
      toolCalls,
      crmCalls: [...crm.calls],
      deal,
      usage,
      costUsd: null,
      latencyMs: Math.round(performance.now() - startedAt),
    },
  };
}

/** Returns the turn number. The history comes from the client, so its size cannot be trusted. */
function checkMessages(messages: ConversationMessage[]): number {
  const leadMessages = messages.filter(({ role }) => role === "user");
  if (leadMessages.length > MAX_LEAD_MESSAGES) {
    throw new TurnError("turn_limit", "This conversation has reached its message limit.");
  }
  const hasInvalidText = leadMessages.some(({ text }) => !text.trim() || text.length > MAX_MESSAGE_CHARS);
  if (hasInvalidText || messages.at(-1)?.role !== "user") {
    throw new TurnError("invalid_request", `Send a message of 1 to ${MAX_MESSAGE_CHARS} characters.`);
  }
  return leadMessages.length;
}

async function readLead(crm: CrmClient, contactId: string): Promise<Lead> {
  let lead;
  try {
    lead = await crm.getLead(contactId);
  } catch (error) {
    if (!(error instanceof CrmError)) throw error;
    throw new TurnError("crm_unavailable", "The CRM is not available right now.", false, { cause: error });
  }
  if (!lead) throw new TurnError("contact_not_found", "This contact does not exist in the CRM.");
  return lead;
}

/** A failure stays in the trace: it does not affect the lead, and the next turn repairs it. */
async function moveDeal(crm: CrmClient, { contactId, deal }: Lead): Promise<DealView> {
  try {
    return await crm.advanceDealStage(contactId);
  } catch (error) {
    if (!(error instanceof CrmError)) throw error;
    // If there was nothing left to move when the turn started, the failed call changes nothing.
    return deal.result === "not_moved" ? { ...deal, result: "pending_retry" } : deal;
  }
}

function toChatMessage({ role, text }: ConversationMessage): ChatMessage {
  return role === "user" ? { role, text } : { role, text, toolCalls: [] };
}
