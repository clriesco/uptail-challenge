import OpenAI from "openai";
import { callProvider } from "./callProvider";
import {
  LlmError,
  type ChatMessage,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
} from "./LlmClient";

type InputItem = OpenAI.Responses.ResponseInputItem;

export class OpenAiLlm implements LlmClient {
  constructor(
    apiKey: string,
    private readonly model: string,
    private readonly client: OpenAI = new OpenAI({ apiKey }),
  ) {}

  async generate(request: LlmRequest): Promise<LlmResponse> {
    const body: OpenAI.Responses.ResponseCreateParamsNonStreaming = {
      model: this.model,
      max_output_tokens: request.maxOutputTokens,
      reasoning: { effort: "low" },
      // OpenAI keeps no copy of the response, so `providerState` must carry the reasoning items.
      store: false,
      instructions: request.system,
      input: request.messages.flatMap(toInputItems),
      tools: request.tools.map((tool) => ({
        type: "function",
        name: tool.name,
        description: tool.description,
        parameters: tool.jsonSchema as Record<string, unknown>,
        strict: true,
      })),
      tool_choice: "auto",
    };
    const response = await callProvider("OpenAI", (signal) =>
      this.client.responses.create(body, { signal }),
    );

    if (response.status !== "completed") {
      const reason = response.incomplete_details?.reason ?? response.error?.message;
      throw new LlmError(
        response.error?.code === "rate_limit_exceeded" ? "rate_limit" : "other",
        `OpenAI returned no complete answer: ${response.status} (${reason})`,
      );
    }

    const parts = response.output
      .filter((item) => item.type === "message")
      .flatMap((message) => message.content);
    // A refusal arrives inside a "completed" response, so the status does not reveal it.
    if (parts.some((part) => part.type === "refusal")) {
      throw new LlmError("other", "OpenAI returned no complete answer: refusal");
    }

    // OpenAI counts cached tokens inside `input_tokens`; the port does not.
    const usage = response.usage!;
    const { cached_tokens, cache_write_tokens } = usage.input_tokens_details;
    return {
      text: parts
        .filter((part) => part.type === "output_text")
        .map((part) => part.text)
        .join("\n"),
      toolCalls: response.output
        .filter((item) => item.type === "function_call")
        .map((item) => ({ id: item.call_id, name: item.name, args: parseArgs(item.arguments) })),
      usage: {
        inputTokens: usage.input_tokens - cached_tokens - cache_write_tokens,
        cacheReadTokens: cached_tokens,
        cacheWriteTokens: cache_write_tokens,
        outputTokens: usage.output_tokens,
      },
      providerState: response.output,
      model: response.model,
    };
  }
}

/** Broken JSON is returned as the raw string: no object schema accepts it, and a trace can show it. */
function parseArgs(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}

function toInputItems(message: ChatMessage): InputItem[] {
  if (message.role === "user") return [{ role: "user", content: message.text }];
  if (message.role === "tool") {
    return [
      {
        type: "function_call_output",
        call_id: message.toolCallId,
        output: JSON.stringify(message.result),
      },
    ];
  }

  const hasText = message.text.trim() !== "";
  // Skipped even with provider state, which would be reasoning that leads to nothing.
  if (!hasText && message.toolCalls.length === 0) return [];

  // Untouched: the API drops reasoning whose surrounding items changed.
  if (message.providerState) return message.providerState as InputItem[];

  const text: InputItem[] = hasText ? [{ role: "assistant", content: message.text }] : [];
  const calls = message.toolCalls.map(({ id, name, args }) => ({
    type: "function_call" as const,
    call_id: id,
    name,
    arguments: JSON.stringify(args),
  }));
  return [...text, ...calls];
}
