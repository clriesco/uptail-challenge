import {
  EDUCATION_LEVELS,
  RULE_IDS,
  type Decision,
  type LeadProfile,
  type QualificationStatus,
  type RuleId,
} from "./types";

type Rule = {
  /** Short name used when the data is still missing. */
  label: string;
  failReason: string;
  /** `null` when the profile does not hold the answer yet, the same meaning `null` has in the profile. */
  passes: (profile: LeadProfile) => boolean | null;
  /** Nothing else the lead says can make up for this failure, so there is no point in asking for the rest. */
  isDealbreaker?: true;
};

/**
 * The client's rules as data: another client is another set of entries, not another `evaluate`.
 * Labels and reasons are written for the client's sales team, who read them in the CRM.
 */
const RULES: Record<RuleId, Rule> = {
  prior_studies: {
    label: "studies",
    failReason: "does not have Bachiller",
    passes: ({ priorStudies }) =>
      priorStudies === null
        ? null
        : EDUCATION_LEVELS.indexOf(priorStudies) >= EDUCATION_LEVELS.indexOf("bachiller"),
  },
  financial_support: {
    label: "financial support",
    failReason: "needs financial support",
    passes: ({ needsFinancialSupport }) =>
      needsFinancialSupport === null ? null : !needsFinancialSupport,
  },
  availability: {
    label: "availability",
    failReason: "not available in the morning or evening slot",
    passes: ({ availability }) => (availability === null ? null : availability !== "neither"),
  },
  program: {
    label: "program",
    failReason: "wants a program that is not in the catalogue",
    passes: ({ program }) => (program === null ? null : program !== "other"),
    isDealbreaker: true,
  },
};

/** `null` or absent means "nothing new", so a turn that learns nothing never erases what is known. */
export function mergeProfile(current: LeadProfile, patch: Partial<LeadProfile>): LeadProfile {
  const program = patch.program ?? current.program;

  return {
    priorStudies: patch.priorStudies ?? current.priorStudies,
    program,
    // Free text only makes sense next to `other`. `program` is what the rule reads, so it wins any conflict.
    programOther: program === "other" ? (patch.programOther ?? current.programOther) : null,
    availability: patch.availability ?? current.availability,
    needsFinancialSupport: patch.needsFinancialSupport ?? current.needsFinancialSupport,
    city: patch.city ?? current.city,
  };
}

/**
 * Always derived from the whole profile and never from the previous status, so a lead who corrects
 * an answer moves between statuses without any transition logic.
 */
export function evaluate(profile: LeadProfile): Decision {
  const rules: Decision["rules"] = RULE_IDS.map((id) => {
    const passes = RULES[id].passes(profile);
    return { id, state: passes === null ? "pending" : passes ? "pass" : "fail" };
  });
  const missing = rules.filter((rule) => rule.state === "pending").map((rule) => rule.id);
  const failed = rules.filter((rule) => rule.state === "fail").map((rule) => rule.id);

  // Any other failure waits for the missing data, so that the client gets a complete record.
  const isDecided = missing.length === 0 || failed.some((id) => RULES[id].isDealbreaker);
  const status: QualificationStatus = !isDecided ? "in_progress" : failed.length > 0 ? "not_qualified" : "qualified";

  return { status, reason: describe(status, missing, failed), rules, missing };
}

function describe(status: QualificationStatus, missing: RuleId[], failed: RuleId[]): string {
  switch (status) {
    case "in_progress":
      return `Missing: ${missing.map((id) => RULES[id].label).join(", ")}.`;
    case "not_qualified":
      return `Not qualified: ${failed.map((id) => RULES[id].failReason).join("; ")}.`;
    case "qualified":
      return "Qualified: meets studies, availability and program, and needs no financial support.";
  }
}
