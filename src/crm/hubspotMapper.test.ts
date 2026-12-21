import { describe, expect, it } from "vitest";
import { evaluate } from "../domain/qualification";
import type { LeadProfile } from "../domain/types";
import type { DealView } from "./CrmClient";
import { fromProfile, fromTransition, toLead, toTransition } from "./hubspotMapper";

const NO_DEAL: DealView = { result: "no_deal", name: null, fromStage: null, toStage: null };
const NOW = new Date("2026-12-21T10:00:00Z");

const EMPTY: LeadProfile = {
  priorStudies: null,
  program: null,
  programOther: null,
  availability: null,
  needsFinancialSupport: null,
  city: null,
};

describe("profile", () => {
  it.each<LeadProfile>([
    EMPTY,
    {
      priorStudies: "vocational_higher",
      program: "other",
      programOther: "MBA",
      availability: "neither",
      needsFinancialSupport: true,
      city: "Madrid",
    },
    { ...EMPTY, needsFinancialSupport: false },
  ])("survives the round trip: %o", (profile) => {
    const written = fromProfile(profile, evaluate(profile), NOW);
    expect(toLead("1", written, NO_DEAL).profile).toEqual(profile);
  });

  it("reads absent, empty and unknown values as not known yet", () => {
    const contact = { lq_prior_studies: null, lq_availability: "", lq_program: "added_by_hand" };
    expect(toLead("1", contact, NO_DEAL)).toMatchObject({ profile: EMPTY, status: "in_progress", firstName: null });
  });

  it("dates only final decisions", () => {
    const final: LeadProfile = {
      priorStudies: "bachelor",
      program: "data_analytics",
      programOther: null,
      availability: "both",
      needsFinancialSupport: false,
      city: null,
    };
    expect(fromProfile(final, evaluate(final), NOW).lq_decided_at).toBe("2026-12-21T10:00:00.000Z");
    expect(fromProfile(EMPTY, evaluate(EMPTY), NOW).lq_decided_at).toBe("");
  });
});

describe("transition", () => {
  it("survives the round trip", () => {
    const transition = { dealId: "10", fromStageId: "new", toStageId: "contacted" };
    expect(toTransition(fromTransition(transition))).toEqual(transition);
  });

  it.each(["", "10:new", "10:new:contacted:extra"])("ignores a malformed value: %j", (value) => {
    expect(toTransition({ lq_deal_transition: value })).toBeNull();
  });
});
