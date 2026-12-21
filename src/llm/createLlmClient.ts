import type { LlmEnv } from "../config/env";
import { AnthropicLlm } from "./anthropic";
import type { LlmClient } from "./LlmClient";
import { OpenAiLlm } from "./openai";

export function createLlmClient(env: LlmEnv): LlmClient {
  switch (env.provider) {
    case "anthropic":
      return new AnthropicLlm(env.apiKey, env.model);
    case "openai":
      return new OpenAiLlm(env.apiKey, env.model);
  }
}
