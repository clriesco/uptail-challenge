import type { LlmEnv } from "../config/env";
import { AnthropicLlm } from "./anthropic";
import type { LlmClient } from "./LlmClient";

export function createLlmClient(env: LlmEnv): LlmClient {
  switch (env.provider) {
    case "anthropic":
      return new AnthropicLlm(env.apiKey, env.model);
    case "openai":
      throw new Error("The OpenAI adapter does not exist yet. Set LLM_PROVIDER=anthropic.");
  }
}
