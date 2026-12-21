import { LlmError, type LlmErrorKind } from "./LlmClient";

/** For the whole call, SDK retries included: nobody waits longer than this for a chat reply. */
const DEADLINE_MS = 30_000;

/** What both adapters share: one deadline, and every SDK failure turned into an `LlmError`. */
export async function callProvider<T>(
  provider: string,
  call: (deadline: AbortSignal) => Promise<T>,
): Promise<T> {
  // The SDKs' own `timeout` is per attempt and is retried, so it would not bound the wait.
  const deadline = AbortSignal.timeout(DEADLINE_MS);
  try {
    return await call(deadline);
  } catch (error) {
    const kind = deadline.aborted ? "timeout" : errorKind(error);
    const detail = error instanceof Error ? error.message : String(error);
    throw new LlmError(kind, `${provider} request failed: ${detail}`, { cause: error });
  }
}

/** Both SDKs put the HTTP status on their error classes. */
function errorKind(error: unknown): LlmErrorKind {
  switch (error instanceof Error && "status" in error && error.status) {
    case 429:
      return "rate_limit";
    case 401:
    case 403:
      return "auth";
    case 408:
    case 504:
      return "timeout";
    default:
      return "other";
  }
}
