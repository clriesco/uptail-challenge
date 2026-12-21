import type { ProgramId } from "./programs";

/** Ordered from lowest to highest: the prior-studies rule compares positions. */
export const EDUCATION_LEVELS = [
  "below_bachiller",
  "bachiller",
  "vocational_higher",
  "bachelor",
  "master_or_higher",
] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const AVAILABILITIES = ["morning", "evening", "both", "neither"] as const;
export type Availability = (typeof AVAILABILITIES)[number];

export const QUALIFICATION_STATUSES = ["in_progress", "qualified", "not_qualified"] as const;
export type QualificationStatus = (typeof QUALIFICATION_STATUSES)[number];

/** In the order the client states the rules, which is also the order they are shown in. */
export const RULE_IDS = ["prior_studies", "financial_support", "availability", "program"] as const;
export type RuleId = (typeof RULE_IDS)[number];

/** `null` always means "not known yet". */
export type LeadProfile = {
  priorStudies: EducationLevel | null;
  /** `other` is a program the client does not offer; `programOther` keeps what the lead asked for. */
  program: ProgramId | "other" | null;
  programOther: string | null;
  availability: Availability | null;
  needsFinancialSupport: boolean | null;
  city: string | null;
};

export type Decision = {
  status: QualificationStatus;
  reason: string;
  rules: { id: RuleId; state: "pending" | "pass" | "fail" }[];
  missing: RuleId[];
};
