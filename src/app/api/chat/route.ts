import { z } from "zod";
import { runTurn, TurnError } from "../../../agent/runTurn";
import { loadHubSpotEnv, loadLlmEnv } from "../../../config/env";
import { HubSpotCrm } from "../../../crm/hubspot";
import { createLlmClient } from "../../../llm/createLlmClient";
import { logTurn } from "../../../observability/logger";
import type { ChatRequest, ChatResponse } from "../contract";
import { contactIdSchema, denyAccess, errorResponse, unexpectedError } from "../http";

/** Only the shape. The limits on messages belong to the conversation, so `runTurn` checks them. */
const chatRequestSchema: z.ZodType<ChatRequest> = z.object({
  contactId: contactIdSchema,
  conversationId: z.uuid(),
  returning: z.boolean(),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string() })),
});

/** The composition root: the only place that chooses which LLM and which CRM a turn uses. */
export async function POST(request: Request): Promise<Response> {
  const body = chatRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return errorResponse("invalid_request", "The request is not valid.");
  const { conversationId, ...input } = body.data;
  const ids = { conversationId, contactId: input.contactId };

  try {
    const hubSpotEnv = loadHubSpotEnv();
    const denied = denyAccess(request, input.contactId, hubSpotEnv);
    if (denied) return denied;

    const llm = createLlmClient(loadLlmEnv());
    const crm = new HubSpotCrm(hubSpotEnv.accessToken); // One per request, so that its calls are this turn's.
    const result: ChatResponse = await runTurn({ llm, crm }, input);
    logTurn(ids, result.trace);
    return Response.json(result);
  } catch (error) {
    if (!(error instanceof TurnError)) return unexpectedError(error);
    logTurn(ids, error);
    return errorResponse(error.code, error.message, error.saved);
  }
}
