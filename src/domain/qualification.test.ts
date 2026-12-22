import { describe, expect, it } from "vitest";
import { evaluate, mergeProfile } from "./qualification";
import type { LeadProfile } from "./types";

const EMPTY: LeadProfile = {
  priorStudies: null,
  program: null,
  programOther: null,
  availability: null,
  needsFinancialSupport: null,
  city: null,
};

const QUALIFIED: LeadProfile = {
  priorStudies: "bachelor",
  program: "data_analytics",
  programOther: null,
  availability: "evening",
  needsFinancialSupport: false,
  city: null,
};

const QUALIFIED_REASON =
  "Qualified: meets studies, availability and program, and needs no financial support.";
const NO_STUDIES = "Not qualified: does not have Bachiller.";
const NEEDS_SUPPORT = "Not qualified: needs financial support.";
const NO_AVAILABILITY = "Not qualified: not available in the morning or evening slot.";
const NOT_IN_CATALOGUE = "Not qualified: wants a program that is not in the catalogue.";

describe("evaluate", () => {
  // Each row changes one answer of a lead who otherwise qualifies.
  it.each<[Partial<LeadProfile>, "qualified" | "not_qualified", string]>([
    [{ priorStudies: "below_bachiller" }, "not_qualified", NO_STUDIES],
    [{ priorStudies: "bachiller" }, "qualified", QUALIFIED_REASON],
    [{ priorStudies: "vocational_higher" }, "qualified", QUALIFIED_REASON],
    [{ priorStudies: "bachelor" }, "qualified", QUALIFIED_REASON],
    [{ priorStudies: "master_or_higher" }, "qualified", QUALIFIED_REASON],
    [{ needsFinancialSupport: false }, "qualified", QUALIFIED_REASON],
    [{ needsFinancialSupport: true }, "not_qualified", NEEDS_SUPPORT],
    [{ availability: "morning" }, "qualified", QUALIFIED_REASON],
    [{ availability: "evening" }, "qualified", QUALIFIED_REASON],
    [{ availability: "both" }, "qualified", QUALIFIED_REASON],
    [{ availability: "neither" }, "not_qualified", NO_AVAILABILITY],
    [{ program: "data_analytics" }, "qualified", QUALIFIED_REASON],
    [{ program: "digital_marketing" }, "qualified", QUALIFIED_REASON],
    [{ program: "education_management" }, "qualified", QUALIFIED_REASON],
    [{ program: "other", programOther: "MBA" }, "not_qualified", NOT_IN_CATALOGUE],
  ])("%o -> %s", (answer, status, reason) => {
    expect(evaluate({ ...QUALIFIED, ...answer })).toMatchObject({ status, reason, missing: [] });
  });

  it("asks for the four answers, in the client's order, when nothing is known", () => {
    expect(evaluate(EMPTY)).toEqual({
      status: "in_progress",
      reason: "Missing: studies, financial support, availability, program.",
      rules: [
        { id: "prior_studies", state: "pending" },
        { id: "financial_support", state: "pending" },
        { id: "availability", state: "pending" },
        { id: "program", state: "pending" },
      ],
      missing: ["prior_studies", "financial_support", "availability", "program"],
    });
  });

  it("lists only the answers still missing", () => {
    const profile = { ...QUALIFIED, needsFinancialSupport: null, availability: null };
    expect(evaluate(profile)).toMatchObject({
      status: "in_progress",
      reason: "Missing: financial support, availability.",
      missing: ["financial_support", "availability"],
    });
  });

  it("stays in progress with three answers even if one already fails, and reports that failure", () => {
    const profile: LeadProfile = { ...QUALIFIED, priorStudies: "below_bachiller", program: null };
    expect(evaluate(profile)).toEqual({
      status: "in_progress",
      reason: "Missing: program.",
      rules: [
        { id: "prior_studies", state: "fail" },
        { id: "financial_support", state: "pass" },
        { id: "availability", state: "pass" },
        { id: "program", state: "pending" },
      ],
      missing: ["program"],
    });
  });

  it("decides at once when the lead wants a program that is not in the catalogue", () => {
    const profile: LeadProfile = { ...EMPTY, program: "other", programOther: "MBA" };
    expect(evaluate(profile)).toMatchObject({
      status: "not_qualified",
      reason: NOT_IN_CATALOGUE,
      missing: ["prior_studies", "financial_support", "availability"],
    });
    expect(evaluate(mergeProfile(profile, { program: "digital_marketing" })).status).toBe("in_progress");
  });

  it("lists every failed rule, in the client's order", () => {
    const profile: LeadProfile = {
      ...QUALIFIED,
      needsFinancialSupport: true,
      priorStudies: "below_bachiller",
    };
    expect(evaluate(profile)).toMatchObject({
      status: "not_qualified",
      reason: "Not qualified: does not have Bachiller; needs financial support.",
    });
  });

  it.each([
    ["empty", EMPTY],
    ["qualified", QUALIFIED],
    ["not qualified", { ...QUALIFIED, needsFinancialSupport: true }],
  ])("ignores the city of a lead who is %s", (_, profile) => {
    expect(evaluate({ ...profile, city: "Valencia" })).toEqual(evaluate(profile));
  });

  it("follows the lead when an answer is corrected, in both directions", () => {
    const rejected = mergeProfile(QUALIFIED, { needsFinancialSupport: true });
    expect(evaluate(rejected).status).toBe("not_qualified");
    expect(evaluate(mergeProfile(rejected, { needsFinancialSupport: false })).status).toBe("qualified");
  });
});

describe("mergeProfile", () => {
  const FULL: LeadProfile = {
    priorStudies: "bachelor",
    program: "other",
    programOther: "MBA",
    availability: "evening",
    needsFinancialSupport: true,
    city: "Madrid",
  };

  it("keeps every known value when the patch is null or absent", () => {
    expect(mergeProfile(FULL, EMPTY)).toEqual(FULL);
    expect(mergeProfile(FULL, {})).toEqual(FULL);
  });

  it("fills an empty profile", () => {
    expect(mergeProfile(EMPTY, FULL)).toEqual(FULL);
  });

  it.each<Partial<LeadProfile>>([
    { priorStudies: "bachiller" },
    { programOther: "Law degree" },
    { availability: "morning" },
    { needsFinancialSupport: false },
    { city: "Valencia" },
  ])("replaces only the value that arrives: %o", (patch) => {
    expect(mergeProfile(FULL, patch)).toEqual({ ...FULL, ...patch });
  });

  it("clears programOther when the lead moves to a program in the catalogue", () => {
    expect(mergeProfile(FULL, { program: "digital_marketing" })).toEqual({
      ...FULL,
      program: "digital_marketing",
      programOther: null,
    });
  });

  it.each<[string, LeadProfile, Partial<LeadProfile>]>([
    ["in the same patch", EMPTY, { program: "data_analytics", programOther: "MBA" }],
    ["already in the profile", QUALIFIED, { programOther: "MBA" }],
  ])("drops programOther when it comes with a catalogue program %s", (_, current, patch) => {
    expect(mergeProfile(current, patch)).toMatchObject({
      program: "data_analytics",
      programOther: null,
    });
  });

  it("drops programOther while the program is unknown, so the agent still has to ask", () => {
    expect(mergeProfile(EMPTY, { programOther: "MBA" })).toEqual(EMPTY);
  });

  it("does not mutate its arguments", () => {
    const current = Object.freeze({ ...FULL });
    const patch = Object.freeze<Partial<LeadProfile>>({ program: "data_analytics", city: "Sevilla" });
    expect(mergeProfile(current, patch)).toMatchObject(patch);
    expect(current).toEqual(FULL);
  });
});
