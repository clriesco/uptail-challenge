import type {
  Availability,
  EducationLevel,
  LeadProfile,
  QualificationStatus,
  RuleId,
} from "../domain/types";

/** How the interface names the domain's values. `Record` makes a new value fail to compile until it has a name. */

export const STATUS_TITLES: Record<QualificationStatus, string> = {
  in_progress: "In progress",
  qualified: "Qualified",
  not_qualified: "Not qualified",
};

/** Short names. The full ones are for the agent and for HubSpot. */
export const PROGRAM_NAMES: Record<Exclude<NonNullable<LeadProfile["program"]>, "other">, string> = {
  data_analytics: "Data Analytics",
  digital_marketing: "Digital Marketing",
  education_management: "Education Management",
};

const EDUCATION_NAMES: Record<EducationLevel, string> = {
  below_bachiller: "Below Bachiller",
  bachiller: "Bachiller",
  vocational_higher: "Higher vocational",
  bachelor: "Bachelor",
  master_or_higher: "Master or higher",
};

const AVAILABILITY_NAMES: Record<Availability, string> = {
  morning: "Morning",
  evening: "Evening",
  both: "Both",
  neither: "Neither",
};

type RuleText = {
  label: string;
  need: string;
  failReason: string;
  /** What was detected, or `null` while it is not known. */
  describe: (profile: LeadProfile) => string | null;
};

export const RULE_TEXTS: Record<RuleId, RuleText> = {
  prior_studies: {
    label: "Prior studies",
    need: "Bachiller or higher",
    failReason: "The lead does not have Bachiller.",
    describe: ({ priorStudies }) => priorStudies && EDUCATION_NAMES[priorStudies],
  },
  financial_support: {
    label: "Financial support",
    need: "Must not need it",
    failReason: "The lead needs financial support, which this client does not offer.",
    describe: ({ needsFinancialSupport }) =>
      needsFinancialSupport === null ? null : needsFinancialSupport ? "Needed" : "Not needed",
  },
  availability: {
    label: "Availability",
    need: "Morning or evening",
    failReason: "The lead cannot attend mornings or evenings.",
    describe: ({ availability }) => availability && AVAILABILITY_NAMES[availability],
  },
  program: {
    label: "Program",
    need: "In the catalogue",
    failReason: "The program is not in the catalogue.",
    describe: ({ program, programOther }) =>
      program === "other" ? (programOther ?? "Another program") : program && PROGRAM_NAMES[program],
  },
};
