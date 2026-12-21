/** The port. It uses the application's own vocabulary: no provider type may appear here. */
export interface LlmClient {
  /** Rejects with `LlmError` when there is no complete answer. */
  generate(request: LlmRequest): Promise<LlmResponse>;
}

export type LlmRequest = {
  system: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
  maxOutputTokens: number;
};

export type ChatMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; toolCalls: ToolCall[]; providerState?: unknown }
  | { role: "tool"; toolCallId: string; result: unknown };

export type ToolDefinition = { name: string; description: string; jsonSchema: object };

/** `args` is already parsed, but not validated: that is the caller's job. */
export type ToolCall = { id: string; name: string; args: unknown };

export type LlmResponse = {
  text: string;
  toolCalls: ToolCall[];
  usage: {
    /** Excludes cached tokens, whatever the provider reports. */
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    /** Includes reasoning. */
    outputTokens: number;
  };
  /**
   * Opaque: send it back on the assistant message within the same turn, never read it.
   * It is only valid while `system`, `tools` and the earlier messages stay exactly the same.
   */
  providerState?: unknown;
  model: string;
};

export type LlmErrorKind = "rate_limit" | "auth" | "timeout" | "other";

export class LlmError extends Error {
  override name = "LlmError";

  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
