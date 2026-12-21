import { z } from "zod";
import type { HubSpotEnv } from "../../config/env";
import { ACCESS_CODE_HEADER, type ApiErrorCode, type ErrorResponse } from "./contract";

const HTTP_STATUS: Record<ApiErrorCode, number> = {
  invalid_request: 400,
  unauthorized: 401,
  contact_not_found: 404,
  turn_limit: 409, // Not 429: waiting does not help, only a new conversation does.
  internal_error: 500,
  crm_unavailable: 502,
  llm_unavailable: 502,
};

/** HubSpot ids are 64-bit integers. */
export const contactIdSchema = z.string().regex(/^\d{1,19}$/);

export function errorResponse(code: ApiErrorCode, message: string, saved: boolean | null = false): Response {
  return Response.json({ saved, error: { code, message } } satisfies ErrorResponse, { status: HTTP_STATUS[code] });
}

export function contactNotFound(): Response {
  return errorResponse("contact_not_found", "We can't find a contact with that ID. Check it and try again.");
}

/** A bug or a missing variable. The detail stays in the server log. */
export function unexpectedError(error: unknown): Response {
  console.error(error);
  return errorResponse("internal_error", "Something went wrong on our side. Try again in a moment.", null);
}

/** Both routes call it, because either one can be called without the other. `null` means "go ahead". */
export function denyAccess(request: Request, contactId: string, env: HubSpotEnv): Response | null {
  const code = request.headers.get(ACCESS_CODE_HEADER);
  if (env.demoAccessCode && code !== env.demoAccessCode) {
    return errorResponse("unauthorized", code ? "That access code is not correct." : "This demo needs an access code.");
  }
  // The same answer as for a contact that does not exist, so that nobody can find out which ones do.
  if (env.allowedContactIds && !env.allowedContactIds.includes(contactId)) return contactNotFound();
  return null;
}
