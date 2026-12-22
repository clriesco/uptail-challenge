import { describe, expect, it } from "vitest";
import { loadHubSpotEnv, loadJudgeEnv, loadLlmEnv } from "./env";

describe("loadLlmEnv", () => {
  it("defaults to OpenAI and its default model", () => {
    expect(loadLlmEnv({ OPENAI_API_KEY: "test-key" })).toEqual({
      provider: "openai",
      apiKey: "test-key",
      model: "gpt-6-luna",
    });
  });

  it("requires only the key of the selected provider", () => {
    expect(loadLlmEnv({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "test-key" })).toEqual({
      provider: "anthropic",
      apiKey: "test-key",
      model: "claude-haiku-5-5",
    });
    expect(() => loadLlmEnv({ LLM_PROVIDER: "anthropic", OPENAI_API_KEY: "test-key" })).toThrow(
      "ANTHROPIC_API_KEY is missing",
    );
  });

  it("treats blank variables as absent", () => {
    expect(() => loadLlmEnv({ OPENAI_API_KEY: "" })).toThrow("OPENAI_API_KEY is missing");
    expect(loadLlmEnv({ LLM_PROVIDER: "", OPENAI_API_KEY: "test-key", OPENAI_MODEL: " " })).toMatchObject({
      provider: "openai",
      model: "gpt-6-luna",
    });
  });
});

describe("loadJudgeEnv", () => {
  const KEYS = { OPENAI_API_KEY: "openai-key", ANTHROPIC_API_KEY: "anthropic-key" };

  it("defaults to OpenAI, whatever the agent uses", () => {
    expect(loadJudgeEnv({ ...KEYS, LLM_PROVIDER: "anthropic", OPENAI_MODEL: "gpt-6-luna" })).toEqual({
      provider: "openai",
      apiKey: "openai-key",
      model: "gpt-6.2-sol",
    });
  });

  it("can be Anthropic while the agent stays with OpenAI", () => {
    expect(loadJudgeEnv({ ...KEYS, LLM_PROVIDER: "openai", JUDGE_PROVIDER: "anthropic" })).toEqual({
      provider: "anthropic",
      apiKey: "anthropic-key",
      model: "claude-sonnet-5-6",
    });
    expect(loadJudgeEnv({ ...KEYS, JUDGE_MODEL: "another-model" }).model).toBe("another-model");
  });

  it("names the missing key", () => {
    expect(() => loadJudgeEnv({ JUDGE_PROVIDER: "anthropic", OPENAI_API_KEY: "openai-key" })).toThrow(
      "ANTHROPIC_API_KEY is missing",
    );
  });
});

describe("loadHubSpotEnv", () => {
  it("names the missing token", () => {
    expect(() => loadHubSpotEnv({})).toThrow("HUBSPOT_ACCESS_TOKEN is missing");
  });

  it("leaves the deployment restrictions off by default", () => {
    expect(loadHubSpotEnv({ HUBSPOT_ACCESS_TOKEN: "test-token" })).toEqual({
      accessToken: "test-token",
      allowedContactIds: null,
      demoAccessCode: null,
    });
  });

  it("parses the contact allowlist", () => {
    const env = loadHubSpotEnv({ HUBSPOT_ACCESS_TOKEN: "test-token", ALLOWED_CONTACT_IDS: "101, 202" });
    expect(env.allowedContactIds).toEqual(["101", "202"]);
  });

  it("rejects a malformed allowlist instead of allowing everyone", () => {
    expect(() => loadHubSpotEnv({ HUBSPOT_ACCESS_TOKEN: "test-token", ALLOWED_CONTACT_IDS: "," })).toThrow(
      "ALLOWED_CONTACT_IDS must be",
    );
  });
});

it("never prints the offending values", () => {
  const load = () => loadLlmEnv({ LLM_PROVIDER: "sensitive-value", OPENAI_API_KEY: "sensitive-value" });
  expect(load).toThrow("LLM_PROVIDER must be openai or anthropic");
  expect(load).not.toThrow("sensitive-value");
});
