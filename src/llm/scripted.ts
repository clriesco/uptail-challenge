import type { LlmClient, LlmRequest, LlmResponse } from "./LlmClient";

/** Test double: plays back prepared answers in order. An `Error` in the script is thrown. */
export class ScriptedLlm implements LlmClient {
  readonly requests: LlmRequest[] = [];
  private readonly script: (LlmResponse | Error)[];

  constructor(script: (LlmResponse | Error)[]) {
    this.script = [...script];
  }

  async generate(request: LlmRequest): Promise<LlmResponse> {
    // A copy, because the agent loop keeps appending to the same `messages` array.
    this.requests.push(structuredClone(request));

    const next = this.script.shift();
    // Not an `LlmError`: the loop would handle it and hide a mistake in the test.
    if (!next) throw new Error(`ScriptedLlm has no answer for call ${this.requests.length}`);
    if (next instanceof Error) throw next;
    return next;
  }
}
