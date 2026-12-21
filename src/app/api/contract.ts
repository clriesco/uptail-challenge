import type { ConversationMessage, TurnErrorCode } from "../../agent/runTurn";
import type { TurnTrace } from "../../agent/trace";

/** What travels between the browser and the server. The browser imports it, so nothing here may pull in server code. */

export const ACCESS_CODE_HEADER = "x-demo-access-code";

/** GET /api/lead?contactId=… */
export type LeadResponse = {
  firstName: string | null;
  greeting: string;
  /** The browser sends it back on every turn: after the first one, the server could no longer tell. */
  returning: boolean;
  trace: Pick<TurnTrace, "decision" | "profile" | "contactProperties" | "deal" | "model" | "maxTurns">;
};

/** POST /api/chat */
export type ChatRequest = {
  contactId: string;
  conversationId: string;
  returning: boolean;
  messages: ConversationMessage[];
};

export type ChatResponse = { reply: string; trace: TurnTrace };

export type ApiErrorCode = TurnErrorCode | "unauthorized" | "internal_error";

export type ErrorResponse = {
  /** Whether the turn wrote anything before it failed. `null` when nobody knows. */
  saved: boolean | null;
  error: { code: ApiErrorCode; message: string };
};
