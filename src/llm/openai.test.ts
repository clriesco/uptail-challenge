import OpenAI from "openai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createLlmClient } from "./createLlmClient";
import { LlmError, type ChatMessage, type LlmRequest } from "./LlmClient";
import { OpenAiLlm } from "./openai";

const REASONING = {
  id: "rs_recorded",
  type: "reasoning",
  content: [],
  encrypted_content: "ZW5jcnlwdGVk",
  summary: [],
};

const FUNCTION_CALL = {
  id: "fc_recorded",
  type: "function_call",
  status: "completed",
  arguments:
    '{"priorStudies":"bachiller","program":"data_analytics","programOther":null,"availability":"evening","needsFinancialSupport":null,"city":"Madrid"}',
  call_id: "call_recorded",
  name: "update_lead_profile",
};

/** A real `gpt-6-luna` response, without the fields that echo the request. Ids and encrypted content were replaced. */
const RECORDED = {
  id: "resp_recorded",
  object: "response",
  status: "completed",
  error: null,
  incomplete_details: null,
  model: "gpt-6-luna",
  output: [REASONING, FUNCTION_CALL],
  usage: {
    input_tokens: 1722,
    input_tokens_details: {
      cache_write_tokens: 104,
      cache_write_tokens_details: { ttl_12h_tokens: 0, ttl_30m_tokens: 104 },
      cached_tokens: 1615,
    },
    output_tokens: 102,
    output_tokens_details: { reasoning_tokens: 52 },
    total_tokens: 1824,
  },
};

/** The real message that followed, once the tool result was sent back. */
const RECORDED_MESSAGE = {
  id: "msg_recorded",
  type: "message",
  status: "completed",
  content: [
    {
      type: "output_text",
      annotations: [],
      logprobs: [],
      text: "Thanks for confirming you live in Madrid; I’ve also noted your Bachiller, interest in Data Analytics, and evening availability. Will you need financial support to study?",
    },
  ],
  phase: "final_answer",
  role: "assistant",
};

const REQUEST: LlmRequest = {
  system: "You are the admissions assistant.",
  messages: [{ role: "user", text: "Hi, I want to study Data Analytics." }],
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
  const sent: OpenAI.Responses.ResponseCreateParams[] = [];
  const client = new OpenAI({
    apiKey: "test-key",
    maxRetries: 0,
    fetch: async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json(body, { status });
    },
  });
  return { llm: new OpenAiLlm("test-key", "gpt-6-luna", client), sent };
}

async function sentInput(messages: ChatMessage[]) {
  const { llm, sent } = setUp();
  await llm.generate({ ...REQUEST, messages });
  return sent[0]?.input;
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("is the client the factory builds for openai", () => {
  const llm = createLlmClient({ provider: "openai", apiKey: "test-key", model: "gpt-6-luna" });

  expect(llm).toBeInstanceOf(OpenAiLlm);
});

describe("response translation", () => {
  it("translates tool call, usage and provider state", async () => {
    const response = await setUp().llm.generate(REQUEST);

    expect(response).toEqual({
      text: "",
      toolCalls: [
        {
          id: "call_recorded",
          name: "update_lead_profile",
          args: {
            priorStudies: "bachiller",
            program: "data_analytics",
            programOther: null,
            availability: "evening",
            needsFinancialSupport: null,
            city: "Madrid",
          },
        },
      ],
      usage: { inputTokens: 3, cacheReadTokens: 1615, cacheWriteTokens: 104, outputTokens: 102 },
      providerState: RECORDED.output,
      model: "gpt-6-luna",
    });
  });

  it("translates text", async () => {
    const response = await setUp({ ...RECORDED, output: [RECORDED_MESSAGE] }).llm.generate(REQUEST);

    expect(response).toMatchObject({ text: RECORDED_MESSAGE.content[0]?.text, toolCalls: [] });
  });

  it("delivers broken arguments as a value that no object schema accepts", async () => {
    const broken = { ...FUNCTION_CALL, arguments: '{"program":' };
    const { toolCalls } = await setUp({ ...RECORDED, output: [broken] }).llm.generate(REQUEST);

    expect(toolCalls).toEqual([
      { id: "call_recorded", name: "update_lead_profile", args: '{"program":' },
    ]);
    expect(z.object({}).safeParse(toolCalls[0]?.args).success).toBe(false);
  });

  it.each([
    [
      "is incomplete",
      { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } },
      { kind: "other", message: expect.stringContaining("max_output_tokens") },
    ],
    [
      "failed",
      { status: "failed", error: { code: "server_error", message: "Try again" } },
      { kind: "other", message: expect.stringContaining("Try again") },
    ],
    [
      "failed because of a rate limit",
      { status: "failed", error: { code: "rate_limit_exceeded", message: "Slow down" } },
      { kind: "rate_limit" },
    ],
    [
      "is a refusal",
      { output: [{ ...RECORDED_MESSAGE, content: [{ type: "refusal", refusal: "I can't." }] }] },
      { kind: "other", message: expect.stringContaining("refusal") },
    ],
  ])("rejects an answer that %s", async (_case, changes, expected) => {
    const { llm } = setUp({ ...RECORDED, ...changes });

    const error = await llm.generate(REQUEST).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject(expected);
  });
});

describe("request translation", () => {
  it("sends the model settings and a strict tool", async () => {
    const { llm, sent } = setUp();

    await llm.generate(REQUEST);

    expect(sent).toEqual([
      {
        model: "gpt-6-luna",
        max_output_tokens: 2048,
        reasoning: { effort: "low" },
        store: false,
        instructions: REQUEST.system,
        input: [{ role: "user", content: "Hi, I want to study Data Analytics." }],
        tools: [
          {
            type: "function",
            name: "update_lead_profile",
            description: "Record facts about the lead.",
            parameters: REQUEST.tools[0]?.jsonSchema,
            strict: true,
          },
        ],
        tool_choice: "auto",
      },
    ]);
  });

  it("sends the provider state back untouched, before the tool results", async () => {
    const { text, toolCalls, providerState } = await setUp().llm.generate(REQUEST);

    const input = await sentInput([
      ...REQUEST.messages,
      { role: "assistant", text, toolCalls, providerState },
      { role: "tool", toolCallId: "call_recorded", result: { saved: true } },
    ]);

    expect(input?.slice(1)).toEqual([
      REASONING,
      FUNCTION_CALL,
      { type: "function_call_output", call_id: "call_recorded", output: '{"saved":true}' },
    ]);
  });

  it("rebuilds an assistant message that has no provider state", async () => {
    const input = await sentInput([
      {
        role: "assistant",
        text: "Noted.",
        toolCalls: [
          { id: "call_1", name: "update_lead_profile", args: { program: "data_analytics" } },
        ],
      },
    ]);

    expect(input).toEqual([
      { role: "assistant", content: "Noted." },
      {
        type: "function_call",
        call_id: "call_1",
        name: "update_lead_profile",
        arguments: '{"program":"data_analytics"}',
      },
    ]);
  });

  it("leaves out blank assistant text", async () => {
    const input = await sentInput([
      { role: "user", text: "Hi" },
      { role: "assistant", text: " ", toolCalls: [] },
      { role: "assistant", text: "", toolCalls: [], providerState: [REASONING] },
      { role: "user", text: "Are you there?" },
      { role: "assistant", text: "", toolCalls: [{ id: "call_1", name: "t", args: {} }] },
    ]);

    expect(input).toEqual([
      { role: "user", content: "Hi" },
      { role: "user", content: "Are you there?" },
      { type: "function_call", call_id: "call_1", name: "t", arguments: "{}" },
    ]);
  });
});

/** `anthropic.test.ts` covers the whole status table, which both adapters share. */
describe("errors", () => {
  it.each([
    [429, "rate_limit", "You exceeded your current quota"],
    [401, "auth", "Incorrect API key"],
    [500, "other", "The server had an error"],
  ])("translates HTTP %i to %s and keeps the reason", async (status, kind, message) => {
    const { llm } = setUp({ error: { message, type: "api_error", code: null } }, status);

    const error = await llm.generate(REQUEST).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LlmError);
    expect(error).toMatchObject({ kind, message: expect.stringContaining(message) });
  });

  it("reports a call that runs past the deadline as a timeout", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());

    await expect(setUp().llm.generate(REQUEST)).rejects.toMatchObject({
      name: "LlmError",
      kind: "timeout",
    });
  });
});
