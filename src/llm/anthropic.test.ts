import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnthropicLlm } from "./anthropic";
import { LlmError, type ChatMessage, type LlmRequest } from "./LlmClient";

/** A real `claude-haiku-5-5` response. Only the ids and the signature were replaced. */
const RECORDED = {
  model: "claude-haiku-5-5",
  id: "msg_recorded",
  type: "message",
  role: "assistant",
  content: [
    { type: "thinking", thinking: "", signature: "c2lnbmF0dXJl" },
    {
      type: "text",
      text: "Thanks, DAW and your Bachiller are noted, and an advisor can tell you more about grant options.",
    },
    {
      type: "tool_use",
      id: "toolu_recorded",
      name: "update_lead_profile",
      input: {
        priorStudies: "bachiller",
        program: "daw",
        programOther: null,
        availability: "evening",
        needsFinancialSupport: true,
        city: null,
      },
      caller: { type: "direct" },
    },
  ],
  container: null,
  stop_reason: "tool_use",
  stop_sequence: null,
  stop_details: null,
  usage: {
    input_tokens: 4,
    cache_creation_input_tokens: 1674,
    cache_read_input_tokens: 0,
    cache_creation: { ephemeral_5m_input_tokens: 1674, ephemeral_1h_input_tokens: 0 },
    output_tokens: 493,
    output_tokens_details: { thinking_tokens: 282 },
    service_tier: "standard",
    inference_geo: "global",
    speed: "standard",
  },
  diagnostics: null,
};

const REQUEST: LlmRequest = {
  system: "You are the admissions assistant.",
  messages: [{ role: "user", text: "Hi, I want to do DAW." }],
  tools: [
    {
      name: "update_lead_profile",
      description: "Record facts about the lead.",
      jsonSchema: { type: "object", properties: {}, additionalProperties: false },
    },
  ],
  maxOutputTokens: 2048,
};

/** The real SDK over a fake network, so its serialization and its error classes are tested too. */
function setUp(body: unknown = RECORDED, status = 200) {
  const sent: Anthropic.MessageCreateParams[] = [];
  const client = new Anthropic({
    apiKey: "test-key",
    maxRetries: 0,
    fetch: async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json(body, { status });
    },
  });
  return { llm: new AnthropicLlm("test-key", "claude-haiku-5-5", client), sent };
}

async function sentMessages(messages: ChatMessage[]) {
  const { llm, sent } = setUp();
  await llm.generate({ ...REQUEST, messages });
  return sent[0]?.messages;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("response translation", () => {
  it("translates text, tool call, usage and provider state", async () => {
    const response = await setUp().llm.generate(REQUEST);

    expect(response).toEqual({
      text: RECORDED.content[1]?.text,
      toolCalls: [
        { id: "toolu_recorded", name: "update_lead_profile", args: RECORDED.content[2]?.input },
      ],
      usage: { inputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 1674, outputTokens: 493 },
      providerState: RECORDED.content,
      model: "claude-haiku-5-5",
    });
  });

  it.each(["max_tokens", "refusal", "model_context_window_exceeded"])(
    "rejects an answer that stopped because of %s",
    async (stop_reason) => {
      const { llm } = setUp({ ...RECORDED, stop_reason });

      const error = await llm.generate(REQUEST).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(LlmError);
      expect(error).toMatchObject({ kind: "other", message: expect.stringContaining(stop_reason) });
    },
  );
});

describe("request translation", () => {
  it("sends the model settings and a strict tool", async () => {
    const { llm, sent } = setUp();

    await llm.generate(REQUEST);

    expect(sent).toEqual([
      {
        model: "claude-haiku-5-5",
        max_tokens: 2048,
        output_config: { effort: "low" },
        cache_control: { type: "ephemeral" },
        system: REQUEST.system,
        messages: [{ role: "user", content: "Hi, I want to do DAW." }],
        tools: [
          {
            name: "update_lead_profile",
            description: "Record facts about the lead.",
            input_schema: REQUEST.tools[0]?.jsonSchema,
            strict: true,
          },
        ],
        tool_choice: { type: "auto" },
      },
    ]);
  });

  it("sends the provider state back untouched and groups tool results in one message", async () => {
    const { text, toolCalls, providerState } = await setUp().llm.generate(REQUEST);

    const messages = await sentMessages([
      ...REQUEST.messages,
      { role: "assistant", text, toolCalls, providerState },
      { role: "tool", toolCallId: "call_1", result: { saved: true } },
      { role: "tool", toolCallId: "call_2", result: { saved: false } },
    ]);

    expect(messages?.slice(1)).toEqual([
      { role: "assistant", content: RECORDED.content },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "call_1", content: '{"saved":true}' },
          { type: "tool_result", tool_use_id: "call_2", content: '{"saved":false}' },
        ],
      },
    ]);
  });

  it("rebuilds an assistant message that has no provider state", async () => {
    const messages = await sentMessages([
      {
        role: "assistant",
        text: "Noted.",
        toolCalls: [{ id: "call_1", name: "update_lead_profile", args: { program: "daw" } }],
      },
    ]);

    expect(messages).toEqual([
      {
        role: "assistant",
        content: [
          { type: "text", text: "Noted." },
          { type: "tool_use", id: "call_1", name: "update_lead_profile", input: { program: "daw" } },
        ],
      },
    ]);
  });

  it("leaves out blank assistant text", async () => {
    const messages = await sentMessages([
      { role: "user", text: "Hi" },
      { role: "assistant", text: " ", toolCalls: [] },
      { role: "user", text: "Are you there?" },
      { role: "assistant", text: "", toolCalls: [{ id: "call_1", name: "t", args: {} }] },
    ]);

    expect(messages).toEqual([
      { role: "user", content: "Hi" },
      { role: "user", content: "Are you there?" },
      { role: "assistant", content: [{ type: "tool_use", id: "call_1", name: "t", input: {} }] },
    ]);
  });
});

describe("errors", () => {
  it.each([
    [429, "rate_limit"],
    [401, "auth"],
    [403, "auth"],
    [504, "timeout"],
    [400, "other"],
    [529, "other"],
  ])("translates HTTP %i to %s", async (status, kind) => {
    const { llm } = setUp({ type: "error", error: { type: "api_error", message: "x" } }, status);

    const error = await llm.generate(REQUEST).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ kind });
  });

  it("reports a call that runs past the deadline as a timeout", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());

    await expect(setUp().llm.generate(REQUEST)).rejects.toMatchObject({
      name: "LlmError",
      kind: "timeout",
    });
  });
});
