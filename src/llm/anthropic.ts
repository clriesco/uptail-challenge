import Anthropic from "@anthropic-ai/sdk";
import { callProvider } from "./callProvider";
import {
  LlmError,
  type ChatMessage,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
} from "./LlmClient";

export class AnthropicLlm implements LlmClient {
  constructor(
    apiKey: string,
    private readonly model: string,
    private readonly client: Anthropic = new Anthropic({ apiKey }),
  ) {}

  async generate(request: LlmRequest): Promise<LlmResponse> {
    const body: Anthropic.MessageCreateParamsNonStreaming = {
      model: this.model,
      max_tokens: request.maxOutputTokens,
      output_config: { effort: "low" },
      // Caches up to the last message, so the second call of a turn re-reads the first one's input.
      cache_control: { type: "ephemeral" },
      system: request.system,
      messages: toAnthropicMessages(request.messages),
      tools: request.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.jsonSchema as Anthropic.Tool.InputSchema,
        strict: true,
      })),
      tool_choice: { type: "auto" },
    };
    const response = await callProvider("Anthropic", (signal) =>
      this.client.messages.create(body, { signal }),
    );

    // An allow-list: a truncated answer, a refusal or a future stop reason must not reach the lead.
    if (response.stop_reason !== "end_turn" && response.stop_reason !== "tool_use") {
      throw new LlmError("other", `Anthropic returned no complete answer: ${response.stop_reason}`);
    }

    return {
      text: response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n"),
      toolCalls: response.content
        .filter((block) => block.type === "tool_use")
        .map(({ id, name, input }) => ({ id, name, args: input })),
      usage: {
        inputTokens: response.usage.input_tokens,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
        outputTokens: response.usage.output_tokens,
      },
      providerState: response.content,
      model: response.model,
    };
  }
}

function toAnthropicMessages(messages: ChatMessage[]): Anthropic.MessageParam[] {
  const result: Anthropic.MessageParam[] = [];
  let toolResults: Anthropic.ToolResultBlockParam[] | null = null;

  for (const message of messages) {
    if (message.role === "tool") {
      // The API requires all the results of one assistant message in the next user message.
      if (!toolResults) {
        toolResults = [];
        result.push({ role: "user", content: toolResults });
      }
      toolResults.push({
        type: "tool_result",
        tool_use_id: message.toolCallId,
        content: JSON.stringify(message.result),
      });
      continue;
    }

    toolResults = null;
    if (message.role === "user") {
      result.push({ role: "user", content: message.text });
      continue;
    }
    const content = toAssistantContent(message);
    // The API rejects blank text, and accepts the two user messages left side by side.
    if (content.length > 0) result.push({ role: "assistant", content });
  }
  return result;
}

function toAssistantContent(
  message: Extract<ChatMessage, { role: "assistant" }>,
): Anthropic.ContentBlockParam[] {
  const hasText = message.text.trim() !== "";
  if (!hasText && message.toolCalls.length === 0) return [];

  // Untouched: `thinking` blocks are signed, and the API rejects an edited sequence.
  if (message.providerState) return message.providerState as Anthropic.ContentBlockParam[];

  const text = hasText ? [{ type: "text" as const, text: message.text }] : [];
  const toolUses = message.toolCalls.map(({ id, name, args }) => ({
    type: "tool_use" as const,
    id,
    name,
    input: args,
  }));
  return [...text, ...toolUses];
}
