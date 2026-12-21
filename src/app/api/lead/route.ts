import { buildGreeting, isReturningLead } from "../../../agent/greeting";
import { compareProperties, MAX_LEAD_MESSAGES } from "../../../agent/trace";
import { loadHubSpotEnv, loadLlmEnv } from "../../../config/env";
import { CrmError } from "../../../crm/CrmClient";
import { HubSpotCrm } from "../../../crm/hubspot";
import { evaluate } from "../../../domain/qualification";
import type { LeadResponse } from "../contract";
import { contactIdSchema, contactNotFound, denyAccess, errorResponse, unexpectedError } from "../http";

/** What the screen needs before the first message. */
export async function GET(request: Request): Promise<Response> {
  const contactId = contactIdSchema.safeParse(new URL(request.url).searchParams.get("contactId"));
  if (!contactId.success) return errorResponse("invalid_request", "A HubSpot contact ID has only digits.");

  try {
    const hubSpotEnv = loadHubSpotEnv();
    const denied = denyAccess(request, contactId.data, hubSpotEnv);
    if (denied) return denied;

    const { model } = loadLlmEnv();
    const lead = await new HubSpotCrm(hubSpotEnv.accessToken).getLead(contactId.data);
    if (!lead) return contactNotFound();

    const { firstName, profile, properties, deal } = lead;
    const returning = isReturningLead(profile);
    const response: LeadResponse = {
      firstName,
      greeting: buildGreeting(firstName, returning),
      returning,
      trace: {
        decision: evaluate(profile),
        profile,
        contactProperties: compareProperties(properties, properties),
        deal,
        model,
        maxTurns: MAX_LEAD_MESSAGES,
      },
    };
    return Response.json(response);
  } catch (error) {
    if (!(error instanceof CrmError)) return unexpectedError(error);
    console.error(error.message);
    return errorResponse("crm_unavailable", "We can't reach HubSpot right now. Try again in a moment.");
  }
}
