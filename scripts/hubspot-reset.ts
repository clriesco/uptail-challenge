import { z } from "zod";
import { loadHubSpotEnv } from "../src/config/env";
import { CONTACTS_PATH, createHubSpotRequest, DEALS_PATH } from "../src/crm/hubspot";
import {
  DEMO_EMAIL,
  findDemoContact,
  getFirstDealStage,
  listContactProperties,
  runScript,
  ScriptError,
} from "./hubspot-shared";

const updatedSchema = z.object({ id: z.string() });

runScript(async () => {
  const request = createHubSpotRequest(loadHubSpotEnv().accessToken);

  const contact = await findDemoContact(request);
  if (!contact) throw new ScriptError(`Contact ${DEMO_EMAIL} not found. Run "npm run hubspot:setup" first.`);

  const [dealId, ...otherDealIds] = contact.dealIds;
  if (!dealId) throw new ScriptError(`Contact ${contact.id} has no deal. Run "npm run hubspot:setup" first.`);
  if (otherDealIds.length > 0) {
    // Guessing which deal belongs to the demo could move one that someone added by hand.
    throw new ScriptError(`Contact ${contact.id} has several deals (${contact.dealIds.join(", ")}). Keep only one.`);
  }

  const stage = await getFirstDealStage(request);
  // The lq_ prefix is reserved for this project, so the list in the setup script is not repeated here.
  const ownProperties = (await listContactProperties(request))
    .map(({ name }) => name)
    .filter((name) => name.startsWith("lq_"));

  // HubSpot clears a property when it receives an empty string.
  await request("PATCH", `${CONTACTS_PATH}/${contact.id}`, updatedSchema, {
    properties: Object.fromEntries([...ownProperties, "city"].map((name) => [name, ""])),
  });
  console.log(`Contact ${contact.id}: qualification data cleared`);

  await request("PATCH", `${DEALS_PATH}/${dealId}`, updatedSchema, {
    properties: { pipeline: stage.pipelineId, dealstage: stage.stageId },
  });
  console.log(`Deal ${dealId}: back in stage "${stage.label}"`);
});
