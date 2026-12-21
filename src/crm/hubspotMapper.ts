import { PROGRAMS } from "../domain/programs";
import {
  AVAILABILITIES,
  EDUCATION_LEVELS,
  QUALIFICATION_STATUSES,
  type Decision,
  type LeadProfile,
} from "../domain/types";
import type { CrmProperties, DealView, Lead } from "./CrmClient";
import type { DealTransition } from "./dealTransition";

/** What the agent learns and decides, in the order the panel shows it. */
const LEAD_PROPERTIES = [
  "lq_status",
  "lq_prior_studies",
  "lq_program",
  "lq_program_other",
  "lq_availability",
  "lq_needs_financial_support",
  "lq_decision_reason",
  "city",
  "lq_decided_at",
] as const;

/**
 * Kept out of `CrmProperties`: it is bookkeeping, and the panel already tells the same story, in
 * readable form, through `DealView`.
 */
const TRANSITION_PROPERTY = "lq_deal_transition";

export const CONTACT_PROPERTIES: readonly string[] = ["firstname", ...LEAD_PROPERTIES, TRANSITION_PROPERTY];

const PROGRAM_VALUES = [...PROGRAMS.map(({ id }) => id), "other" as const];

/** HubSpot returns more properties than requested, the email among them, so only known names pass. */
export function toCrmProperties(contact: CrmProperties): CrmProperties {
  return Object.fromEntries(LEAD_PROPERTIES.map((name) => [name, contact[name] || null]));
}

export function toLead(contactId: string, contact: CrmProperties, deal: DealView): Lead {
  const support = contact.lq_needs_financial_support;

  return {
    contactId,
    firstName: contact.firstname || null,
    profile: {
      priorStudies: oneOf(EDUCATION_LEVELS, contact.lq_prior_studies),
      program: oneOf(PROGRAM_VALUES, contact.lq_program),
      programOther: contact.lq_program_other || null,
      availability: oneOf(AVAILABILITIES, contact.lq_availability),
      needsFinancialSupport: support === "yes" ? true : support === "no" ? false : null,
      city: contact.city || null,
    },
    status: oneOf(QUALIFICATION_STATUSES, contact.lq_status) ?? "in_progress",
    properties: toCrmProperties(contact),
    deal,
  };
}

/** Writes every property, with "" for unknown ones, because HubSpot clears a property that way. */
export function fromProfile(
  profile: LeadProfile,
  decision: Decision,
  now: Date,
): Record<(typeof LEAD_PROPERTIES)[number], string> {
  const { needsFinancialSupport } = profile;

  return {
    lq_status: decision.status,
    lq_prior_studies: profile.priorStudies ?? "",
    lq_program: profile.program ?? "",
    lq_program_other: profile.programOther ?? "",
    lq_availability: profile.availability ?? "",
    lq_needs_financial_support: needsFinancialSupport === null ? "" : needsFinancialSupport ? "yes" : "no",
    lq_decision_reason: decision.reason,
    city: profile.city ?? "",
    // The date of the last save with a final decision. Keeping the first one would need a read before each write.
    lq_decided_at: decision.status === "in_progress" ? "" : now.toISOString(),
  };
}

/** A value that does not have the expected shape counts as no transition, and the next move overwrites it. */
export function toTransition(contact: CrmProperties): DealTransition | null {
  const [dealId, fromStageId, toStageId, ...rest] = contact[TRANSITION_PROPERTY]?.split(":") ?? [];
  if (!dealId || !fromStageId || !toStageId || rest.length > 0) return null;
  return { dealId, fromStageId, toStageId };
}

export function fromTransition({ dealId, fromStageId, toStageId }: DealTransition): Record<string, string> {
  return { [TRANSITION_PROPERTY]: `${dealId}:${fromStageId}:${toStageId}` };
}

/** An option that someone added in HubSpot counts as unknown: the agent asks again instead of failing. */
function oneOf<Value extends string>(values: readonly Value[], raw: string | null | undefined): Value | null {
  return values.find((value) => value === raw) ?? null;
}
