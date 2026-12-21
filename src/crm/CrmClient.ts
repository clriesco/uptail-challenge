import type { Decision, LeadProfile } from "../domain/types";

/** The CRM's own property names and values. Only for display: nothing decides on them. */
export type CrmProperties = Record<string, string | null>;

/** Stages are labels, not ids, because the panel shows them as sales reads them in the CRM. */
export type DealView = {
  result: "not_moved" | "moved" | "already_moved" | "no_deal" | "no_next_stage" | "pending_retry";
  name: string | null;
  fromStage: string | null;
  toStage: string | null;
};

export type Lead = {
  contactId: string;
  firstName: string | null;
  profile: LeadProfile;
  status: Decision["status"];
  properties: CrmProperties;
  deal: DealView;
};

/** One HTTP call. `status` is `null` when no answer arrived. */
export type CrmCall = { operation: string; status: number | null; latencyMs: number };

/** Every method rejects with `CrmError` when the CRM fails. */
export interface CrmClient {
  readonly calls: readonly CrmCall[];
  /** `null` when the contact does not exist. */
  getLead(contactId: string): Promise<Lead | null>;
  saveLeadProfile(contactId: string, profile: LeadProfile, decision: Decision): Promise<CrmProperties>;
  /** Safe to repeat: a lead's deal advances one stage, once. */
  advanceDealStage(contactId: string): Promise<DealView>;
}

/** The message never carries request headers, so it is safe to log. */
export class CrmError extends Error {
  override name = "CrmError";
  readonly kind: "not_found" | "auth" | "rate_limit" | "unavailable";

  constructor(
    /** `null` when no answer arrived. */
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.kind = kindOf(status);
  }

  /** Read from the status and not from `kind`: a 400 is also `unavailable`, but repeating it is useless. */
  get isTransient(): boolean {
    return this.status === null || this.status === 429 || this.status >= 500;
  }
}

function kindOf(status: number | null): CrmError["kind"] {
  if (status === 404) return "not_found";
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate_limit";
  return "unavailable";
}
