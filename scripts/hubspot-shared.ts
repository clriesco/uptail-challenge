import { z } from "zod";
import { EnvError } from "../src/config/env";
import { CrmError } from "../src/crm/CrmClient";
import {
  CONTACTS_PATH,
  contactSchema,
  DEAL_PIPELINES_PATH,
  HUBSPOT_API_VERSION,
  pipelineSchema,
  type HubSpotRequest,
} from "../src/crm/hubspot";

export const CONTACT_PROPERTIES_PATH = `/crm/properties/${HUBSPOT_API_VERSION}/contacts`;

/** The email is the demo contact's identity: neither script touches any other contact. */
export const DEMO_EMAIL = "lucia.demo@example.com";

/** An expected dead end whose message already tells the user what to do. */
export class ScriptError extends Error {
  override name = "ScriptError";
}

/** Only what the setup script defines: whatever else HubSpot returns is dropped. */
const propertiesSchema = z.object({
  results: z.array(
    z.object({
      name: z.string(),
      label: z.string(),
      options: z.array(
        z.object({ value: z.string(), label: z.string(), displayOrder: z.number(), hidden: z.boolean() }),
      ),
    }),
  ),
});

export async function listContactProperties(request: HubSpotRequest) {
  const { results } = await request("GET", CONTACT_PROPERTIES_PATH, propertiesSchema);
  return results;
}

export type DemoContact = { id: string; dealIds: string[] };

export async function findDemoContact(request: HubSpotRequest): Promise<DemoContact | null> {
  const path = `${CONTACTS_PATH}/${encodeURIComponent(DEMO_EMAIL)}?idProperty=email&associations=deals`;
  try {
    return await request("GET", path, contactSchema);
  } catch (error) {
    if (error instanceof CrmError && error.kind === "not_found") return null;
    throw error;
  }
}

const pipelinesSchema = z.object({ results: z.array(pipelineSchema) });

export type DealStage = { pipelineId: string; stageId: string; label: string };

export async function getFirstDealStage(request: HubSpotRequest): Promise<DealStage> {
  const { results } = await request("GET", DEAL_PIPELINES_PATH, pipelinesSchema);
  // HubSpot does not promise array order, only displayOrder.
  const pipeline =
    results.find(({ id }) => id === "default") ?? results.toSorted((a, b) => a.displayOrder - b.displayOrder)[0];
  const stage = pipeline?.stages[0];
  if (!pipeline || !stage) throw new ScriptError("The HubSpot account has no deal pipeline with stages.");
  return { pipelineId: pipeline.id, stageId: stage.id, label: stage.label };
}

/** Expected failures print one line; anything else keeps its stack, because it is a bug. */
export function runScript(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    const isExpected =
      error instanceof EnvError || error instanceof CrmError || error instanceof ScriptError;
    console.error(isExpected ? error.message : error);
    process.exitCode = 1;
  });
}
