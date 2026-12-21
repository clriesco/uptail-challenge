import { evaluate } from "../domain/qualification";
import { RULE_IDS, type LeadProfile } from "../domain/types";

/** The interface speaks first, with this text: no model call, so it is instant and always the same. */
export function buildGreeting(firstName: string | null, returning: boolean): string {
  const name = firstName ? ` ${firstName}` : "";
  return returning
    ? `Hi again${name}! This is Demo School's AI assistant. Has anything changed since we last talked?`
    : `Hi${name}! I'm Demo School's AI assistant. Which program are you interested in?`;
}

/**
 * Call it once, when the conversation opens: from the second turn on, a new lead has answers too.
 * The city does not count, because sales may have filled it in before any conversation.
 */
export function isReturningLead(profile: LeadProfile): boolean {
  return evaluate(profile).missing.length < RULE_IDS.length;
}
