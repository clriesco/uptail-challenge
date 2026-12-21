import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { buildGreeting, isReturningLead } from "../src/agent/greeting";
import { runTurn, TurnError, type ConversationMessage } from "../src/agent/runTurn";
import type { TurnTrace } from "../src/agent/trace";
import { loadHubSpotEnv, loadLlmEnv } from "../src/config/env";
import { HubSpotCrm } from "../src/crm/hubspot";
import { createLlmClient } from "../src/llm/createLlmClient";
import { runScript, ScriptError } from "./hubspot-shared";

runScript(async () => {
  const { contact: contactId } = parseArgs({ options: { contact: { type: "string" } } }).values;
  if (!contactId) throw new ScriptError("Usage: npm run chat -- --contact <id>");

  const { accessToken } = loadHubSpotEnv();
  const llm = createLlmClient(loadLlmEnv());

  const lead = await new HubSpotCrm(accessToken).getLead(contactId);
  if (!lead) throw new ScriptError(`Contact ${contactId} not found.`);
  const returning = isReturningLead(lead.profile);
  console.log(`Agent: ${buildGreeting(lead.firstName, returning)}`);

  let messages: ConversationMessage[] = [];
  const isTyping = process.stdin.isTTY;
  const input = createInterface({ input: process.stdin, output: process.stdout, terminal: isTyping, prompt: "\nLead: " });
  input.prompt();

  for await (const line of input) {
    const text = line.trim();
    if (text) {
      // Piped messages do not show up by themselves, and the transcript needs them.
      if (!isTyping) console.log(text);
      const attempt: ConversationMessage[] = [...messages, { role: "user", text }];
      try {
        const crm = new HubSpotCrm(accessToken); // One per turn, so that its calls are this turn's.
        const { reply, trace } = await runTurn({ llm, crm }, { contactId, messages: attempt, returning });
        messages = [...attempt, { role: "assistant", text: reply }];
        console.log(`Agent: ${reply}\n${summarize(trace)}`);
      } catch (error) {
        if (!(error instanceof TurnError)) throw error;
        // The failed message is left out of the history: the lead can send it again.
        const cause = error.cause instanceof Error ? ` (${error.cause.message})` : "";
        console.log(`Error: ${error.code}, saved: ${error.saved}. ${error.message}${cause}`);
      }
    }
    input.prompt();
  }
  console.log();
});

function summarize({ decision, contactProperties, deal, usage, latencyMs }: TurnTrace): string {
  const changes = contactProperties.filter(({ changed }) => changed).map(({ name, value }) => `${name}=${value}`);
  const inputTokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return [
    `  [${decision.status}`,
    decision.reason,
    changes.join(", ") || "no changes",
    `deal: ${deal.result} (${deal.fromStage} -> ${deal.toStage})`,
    `${inputTokens}+${usage.outputTokens} tokens`,
    `${latencyMs} ms]`,
  ].join(" | ");
}
