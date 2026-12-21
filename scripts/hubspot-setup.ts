import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { loadHubSpotEnv } from "../src/config/env";
import { CONTACTS_PATH, createHubSpotRequest, DEALS_PATH, type HubSpotRequest } from "../src/crm/hubspot";
import { PROGRAMS } from "../src/domain/programs";
import {
  AVAILABILITIES,
  EDUCATION_LEVELS,
  QUALIFICATION_STATUSES,
  type Availability,
  type EducationLevel,
  type QualificationStatus,
} from "../src/domain/types";
import {
  CONTACT_PROPERTIES_PATH,
  DEMO_EMAIL,
  findDemoContact,
  getFirstDealStage,
  listContactProperties,
  runScript,
  type DemoContact,
} from "./hubspot-shared";

const PROPERTY_GROUP = "contactinformation";
const DEAL_TO_CONTACT_ASSOCIATION_TYPE_ID = 3;

// Typing the labels as Record makes a new domain value without a label a compile error.
const STATUS_LABELS: Record<QualificationStatus, string> = {
  in_progress: "In progress",
  qualified: "Qualified",
  not_qualified: "Not qualified",
};
const EDUCATION_LABELS: Record<EducationLevel, string> = {
  below_bachiller: "Below Bachiller",
  bachiller: "Bachiller",
  vocational_higher: "Higher vocational training",
  bachelor: "Bachelor's degree",
  master_or_higher: "Master's degree or higher",
};
const AVAILABILITY_LABELS: Record<Availability, string> = {
  morning: "Morning (9:00-14:00)",
  evening: "Evening (18:00-22:00)",
  both: "Both",
  neither: "Neither",
};

type Option = { value: string; label: string };

type PropertyDefinition = {
  name: string;
  label: string;
  type: string;
  fieldType: string;
  options?: (Option & { displayOrder: number; hidden: boolean })[];
};

const CONTACT_PROPERTIES: PropertyDefinition[] = [
  select("lq_status", "Qualification status", toOptions(QUALIFICATION_STATUSES, STATUS_LABELS)),
  select("lq_prior_studies", "Prior studies", toOptions(EDUCATION_LEVELS, EDUCATION_LABELS)),
  select("lq_program", "Program of interest", [
    ...PROGRAMS.map(({ id, name }) => ({ value: id, label: name })),
    { value: "other", label: "Other" },
  ]),
  { name: "lq_program_other", label: "Other program requested", type: "string", fieldType: "text" },
  select("lq_availability", "Availability", toOptions(AVAILABILITIES, AVAILABILITY_LABELS)),
  // A select rather than a checkbox: "unknown" and "not needed" must look different in the CRM.
  select("lq_needs_financial_support", "Needs financial support", [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ]),
  { name: "lq_decision_reason", label: "Decision reason", type: "string", fieldType: "textarea" },
  { name: "lq_decided_at", label: "Decided at", type: "datetime", fieldType: "date" },
  { name: "lq_deal_transition", label: "Deal stage transition", type: "string", fieldType: "text" },
];

function select(name: string, label: string, options: Option[]): PropertyDefinition {
  return {
    name,
    label,
    type: "enumeration",
    fieldType: "select",
    options: options.map((option, displayOrder) => ({ ...option, displayOrder, hidden: false })),
  };
}

function toOptions<Value extends string>(values: readonly Value[], labels: Record<Value, string>): Option[] {
  return values.map((value) => ({ value, label: labels[value] }));
}

const createdSchema = z.object({ id: z.string() });
const propertySchema = z.object({ name: z.string() });

async function ensureProperties(request: HubSpotRequest): Promise<void> {
  const existing = new Map((await listContactProperties(request)).map((property) => [property.name, property]));

  for (const property of CONTACT_PROPERTIES) {
    const { name, label, options = [] } = property;
    const current = existing.get(name);

    if (!current) {
      await request("POST", CONTACT_PROPERTIES_PATH, propertySchema, { ...property, groupName: PROPERTY_GROUP });
      console.log(`Property ${name}: created`);
    } else if (isDeepStrictEqual(current, { name, label, options })) {
      console.log(`Property ${name}: already exists`);
    } else {
      // The new list replaces the old one, so an option added by hand in HubSpot is lost: this file is the source.
      await request("PATCH", `${CONTACT_PROPERTIES_PATH}/${name}`, propertySchema, { label, options });
      console.log(`Property ${name}: updated`);
    }
  }
}

async function ensureContact(request: HubSpotRequest): Promise<DemoContact> {
  const existing = await findDemoContact(request);
  if (existing) {
    console.log(`Contact ${existing.id}: already exists`);
    return existing;
  }
  const { id } = await request("POST", CONTACTS_PATH, createdSchema, {
    properties: { email: DEMO_EMAIL, firstname: "Lucía", lastname: "Demo" },
  });
  console.log(`Contact ${id}: created`);
  return { id, dealIds: [] };
}

async function ensureDeal(request: HubSpotRequest, contact: DemoContact): Promise<void> {
  if (contact.dealIds.length > 0) {
    console.log(`Deal ${contact.dealIds.join(", ")}: already exists`);
    return;
  }
  const stage = await getFirstDealStage(request);
  // Created and associated in one call, so a failure cannot leave an orphan deal that a rerun would duplicate.
  const { id } = await request("POST", DEALS_PATH, createdSchema, {
    properties: { dealname: "Lucía Demo - Admission", pipeline: stage.pipelineId, dealstage: stage.stageId },
    associations: [
      {
        to: { id: contact.id },
        types: [
          {
            associationCategory: "HUBSPOT_DEFINED",
            associationTypeId: DEAL_TO_CONTACT_ASSOCIATION_TYPE_ID,
          },
        ],
      },
    ],
  });
  console.log(`Deal ${id}: created in stage "${stage.label}"`);
}

runScript(async () => {
  const request = createHubSpotRequest(loadHubSpotEnv().accessToken);

  await ensureProperties(request);
  const contact = await ensureContact(request);
  await ensureDeal(request, contact);

  console.log(`\ncontactId: ${contact.id}`);
  console.log(`Demo: http://localhost:3000/?contactId=${contact.id}`);
});
