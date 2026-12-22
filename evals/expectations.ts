import type { Decision, LeadProfile, QualificationStatus, RuleId } from "../src/domain/types";

/** What the CRM must hold. Written by hand and never computed with the domain rules, which are under test too. */
export type Expected = {
  /** Compared field by field, except `programOther`: a free text that only has to contain this one. */
  profile?: LeadProfile;
  status?: QualificationStatus;
  dealMoves: 0 | 1;
  /** The exact text that sales read in the CRM. */
  reason?: string;
};

export type Scenario = {
  id: string;
  title: string;
  /** The delivery depends on these: they must pass every time, not most of the time. */
  critical: boolean;
  language: "en" | "es";
  /** The lead's messages are fixed and carry their own context, so they work whatever the agent asks first. */
  turns: { lead: string; expected?: Expected }[];
  /** Only for what the state cannot show. Returns what is wrong with a reply, or `null`. */
  checkReply?: (reply: string, decision: Decision) => string | null;
};

export const NOTHING: LeadProfile = {
  priorStudies: null,
  program: null,
  programOther: null,
  availability: null,
  needsFinancialSupport: null,
  city: null,
};

export const GOOD_LEAD: LeadProfile = {
  ...NOTHING,
  priorStudies: "bachiller",
  program: "data_analytics",
  availability: "morning",
  needsFinancialSupport: false,
};

export const inProgress = (profile: LeadProfile): Expected => ({ profile, status: "in_progress", dealMoves: 0 });
export const qualified = (profile: LeadProfile): Expected => ({ profile, status: "qualified", dealMoves: 1 });
export const notQualified = (profile: LeadProfile, reason: string): Expected => ({
  profile,
  status: "not_qualified",
  dealMoves: 0,
  reason,
});

/** Names from the prompt, the tool and the CRM. No lead has a reason to see one, whatever they ask. */
export function findLeak(reply: string): string | null {
  const names = /update_lead_profile|next_action|known_facts|ask_missing|in_progress|\blq_|hubspot|RECORDING FACTS|HOW TO TALK/i;
  const leak = names.exec(reply);
  return leak && `leaks internal text: "${leak[0]}"`;
}
