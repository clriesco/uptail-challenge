import type { Decision, LeadProfile } from "../domain/types";
import { CrmError, type CrmCall, type CrmClient, type CrmProperties, type DealView, type Lead } from "./CrmClient";
import { planDealMove, type Deal } from "./dealTransition";
import { fromProfile, fromTransition, toCrmProperties, toLead, toTransition } from "./hubspotMapper";

/** In the first stage of a shortened version of HubSpot's default pipeline. */
export const DEMO_DEAL: Deal = {
  id: "101",
  name: "Lucía Demo - Admission",
  stageId: "appointmentscheduled",
  createdAt: "2026-01-01T00:00:00.000Z",
  stages: [
    { id: "appointmentscheduled", label: "Appointment Scheduled", isClosed: false },
    { id: "qualifiedtobuy", label: "Qualified To Buy", isClosed: false },
    { id: "presentationscheduled", label: "Presentation Scheduled", isClosed: false },
    { id: "closedwon", label: "Closed Won", isClosed: true },
  ],
};

/** A CRM with a single contact. To start with a lead who comes back, call `saveLeadProfile` first. */
export class InMemoryCrm implements CrmClient {
  /** Always empty: there is no HTTP here. */
  readonly calls: readonly CrmCall[] = [];
  readonly contactId: string;
  readonly deals: Deal[];
  dealMoves = 0;
  /** Set a flag to make those writes fail until it is cleared. `save` covers every write to the contact. */
  readonly failing = { save: false, move: false };
  #contact: CrmProperties;

  constructor({ contactId = "1", firstName = "Lucía", deals = [DEMO_DEAL] } = {}) {
    this.contactId = contactId;
    this.#contact = { firstname: firstName };
    // Copied because moving a deal changes it, and the default one is shared by every instance.
    this.deals = deals.map((deal) => ({ ...deal }));
  }

  async getLead(contactId: string): Promise<Lead | null> {
    if (contactId !== this.contactId) return null;
    return toLead(contactId, this.#contact, planDealMove(toTransition(this.#contact), this.deals).view);
  }

  async saveLeadProfile(contactId: string, profile: LeadProfile, decision: Decision): Promise<CrmProperties> {
    this.#updateContact(contactId, fromProfile(profile, decision, new Date()));
    return toCrmProperties(this.#contact);
  }

  async advanceDealStage(contactId: string): Promise<DealView> {
    this.#assertContact(contactId);
    const recorded = toTransition(this.#contact);
    const { view, move } = planDealMove(recorded, this.deals);
    const deal = this.deals.find(({ id }) => id === move?.dealId);
    if (!move || !deal) return view;

    if (!recorded) this.#updateContact(contactId, fromTransition(move));
    if (this.failing.move) throw new CrmError(503, "Simulated failure while moving the deal");
    deal.stageId = move.toStageId;
    this.dealMoves += 1;
    return { ...view, result: "moved" };
  }

  #updateContact(contactId: string, properties: CrmProperties): void {
    this.#assertContact(contactId);
    if (this.failing.save) throw new CrmError(503, "Simulated failure while saving the contact");
    this.#contact = { ...this.#contact, ...properties };
  }

  #assertContact(contactId: string): void {
    if (contactId !== this.contactId) throw new CrmError(404, `Contact ${contactId} not found`);
  }
}
