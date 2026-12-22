import { z } from "zod";
import { CrmError, type CrmClient, type Lead } from "../crm/CrmClient";
import { PROGRAMS } from "../domain/programs";
import { evaluate, mergeProfile } from "../domain/qualification";
import {
  AVAILABILITIES,
  EDUCATION_LEVELS,
  type LeadProfile,
  type QualificationStatus,
  type RuleId,
} from "../domain/types";
import type { ToolCall, ToolDefinition } from "../llm/LlmClient";

const MAX_FREE_TEXT_CHARS = 100;

/** Cut here and not with `max()`: providers reject length limits in the schema, and a retry costs a call. */
const freeText = z
  .string()
  .nullable()
  .transform((text) => text?.trim().slice(0, MAX_FREE_TEXT_CHARS) || null);

/**
 * The only definition of the arguments: the JSON Schema and the validation come from it. Every field
 * is required and nullable, as strict mode asks. An extra key, such as a contact id, is an error.
 */
const argsSchema = z.strictObject({
  priorStudies: z
    .enum(EDUCATION_LEVELS)
    .nullable()
    .describe(
      "Highest level of studies the lead has completed. below_bachiller: did not finish Bachiller " +
        "(upper secondary, ages 16-18), for example only compulsory secondary school. bachiller: finished it, " +
        "or its equivalent abroad (high school diploma, A-levels). vocational_higher: higher vocational " +
        "training. bachelor: any university degree. master_or_higher: a master's degree or a PhD.",
    ),
  program: z
    .enum([...PROGRAMS.map(({ id }) => id), "other"])
    .nullable()
    .describe(
      `Program the lead wants. ${PROGRAMS.map(({ id, name }) => `${id}: ${name}`).join(". ")}. ` +
        "other: a program we do not offer, only once you have told the lead which ones we have and they have turned " +
        "them down. Never the first time they name it: send null then.",
    ),
  programOther: freeText.describe(
    'The program the lead asked for, in a few words. Send it together with program "other"; otherwise null.',
  ),
  availability: z
    .enum(AVAILABILITIES)
    .nullable()
    .describe(
      "When the lead can attend. morning: 9:00-14:00. evening: 18:00-22:00. both: either of them. " +
        "neither: they cannot attend in any of the two.",
    ),
  needsFinancialSupport: z
    .boolean()
    .nullable()
    .describe(
      "true: the lead needs a scholarship or grant to study. false: they do not, or they can pay without it. " +
        "null: they have not said clearly either way.",
    ),
  city: freeText.describe("City where the lead lives."),
});

export const UPDATE_LEAD_PROFILE: ToolDefinition = {
  name: "update_lead_profile",
  description:
    "Records what the lead has said about themselves. Call it when they state or correct any of these facts. " +
    "Send null for everything they did not state: null never erases what is already known.",
  // "input" describes what the model sends, before the texts are trimmed.
  jsonSchema: z.toJSONSchema(argsSchema, { io: "input" }),
};

type NextAction = "ask_missing" | "close_qualified" | "close_not_qualified" | "retry_later";
type Guidance = { missing: RuleId[]; failed: RuleId[]; next_action: NextAction };
type ToolResult = ({ saved: boolean } & Guidance) | { saved: false; errors: string[] };

/** Built by the server. The model never chooses the contact. */
type ToolContext = { crm: CrmClient; lead: Lead };

const NEXT_ACTIONS: Record<QualificationStatus, NextAction> = {
  in_progress: "ask_missing",
  qualified: "close_qualified",
  not_qualified: "close_not_qualified",
};

/** The model gets the same words in the prompt, when a turn starts, and in the tool result. */
export function guide(profile: LeadProfile): Guidance {
  const { status, rules, missing } = evaluate(profile);
  const failed = rules.filter(({ state }) => state === "fail").map(({ id }) => id);
  return { missing, failed, next_action: NEXT_ACTIONS[status] };
}

/** `result` goes back to the model. `lead` is always what the CRM holds, never what it failed to store. */
export async function handleUpdateLeadProfile(
  call: ToolCall,
  { crm, lead }: ToolContext,
): Promise<{ result: ToolResult; lead: Lead; wrote: boolean }> {
  const args = argsSchema.safeParse(call.args);
  if (call.name !== UPDATE_LEAD_PROFILE.name || !args.success) {
    const errors = args.error?.issues.map(({ path, message }) => [...path, message].join(": "));
    return { result: { saved: false, errors: errors ?? [`Unknown tool: ${call.name}`] }, lead, wrote: false };
  }

  const profile = mergeProfile(lead.profile, args.data);
  const decision = evaluate(profile);

  // Repeating a known fact is common ("as I said, mornings"). Writing it again would only cost a call and
  // move the decision date. The status is compared too, so that a stale one in the CRM gets corrected.
  const isKnown = decision.status === lead.status && isSameProfile(profile, lead.profile);
  if (isKnown) return { result: { saved: true, ...guide(profile) }, lead, wrote: false };

  try {
    const properties = await crm.saveLeadProfile(lead.contactId, profile, decision);
    return {
      result: { saved: true, ...guide(profile) },
      lead: { ...lead, profile, status: decision.status, properties },
      wrote: true,
    };
  } catch (error) {
    if (!(error instanceof CrmError)) throw error;
    return { result: { saved: false, ...guide(lead.profile), next_action: "retry_later" }, lead, wrote: false };
  }
}

function isSameProfile(a: LeadProfile, b: LeadProfile): boolean {
  return (Object.keys(a) as (keyof LeadProfile)[]).every((field) => a[field] === b[field]);
}
