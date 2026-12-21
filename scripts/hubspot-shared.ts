import { z } from "zod";
import { EnvError } from "../src/config/env";

const BASE_URL = "https://api.hubapi.com";
const API_VERSION = "2026-09";

export const CONTACTS_PATH = `/crm/objects/${API_VERSION}/contacts`;
export const DEALS_PATH = `/crm/objects/${API_VERSION}/deals`;
export const CONTACT_PROPERTIES_PATH = `/crm/properties/${API_VERSION}/contacts`;
const DEAL_PIPELINES_PATH = `/crm/pipelines/${API_VERSION}/deals`;

/** The email is the demo contact's identity: neither script touches any other contact. */
export const DEMO_EMAIL = "lucia.demo@example.com";

/** The message carries what HubSpot answered, never the request headers. */
class HubSpotError extends Error {
  override name = "HubSpotError";

  constructor(
    request: string,
    readonly status: number,
    detail: string,
  ) {
    super(`HubSpot answered ${status} to ${request}: ${detail}`);
  }
}

/** An expected dead end whose message already tells the user what to do. */
export class ScriptError extends Error {
  override name = "ScriptError";
}

export type HubSpotRequest = <Schema extends z.ZodType>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  responseSchema: Schema,
  body?: unknown,
) => Promise<z.output<Schema>>;

export function createHubSpotRequest(accessToken: string): HubSpotRequest {
  return async (method, path, responseSchema, body) => {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });

    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = z.object({ message: z.string() }).safeParse(payload);
      const detail = error.success ? error.data.message : "no error message in the response";
      throw new HubSpotError(`${method} ${path}`, response.status, detail);
    }
    return responseSchema.parse(payload);
  };
}

const propertiesSchema = z.object({ results: z.array(z.object({ name: z.string() })) });

export async function listContactPropertyNames(request: HubSpotRequest): Promise<string[]> {
  const { results } = await request("GET", CONTACT_PROPERTIES_PATH, propertiesSchema);
  return results.map(({ name }) => name);
}

const contactSchema = z.object({
  id: z.string(),
  associations: z
    .object({ deals: z.object({ results: z.array(z.object({ id: z.string() })) }).optional() })
    .optional(),
});

export type DemoContact = { id: string; dealIds: string[] };

export async function findDemoContact(request: HubSpotRequest): Promise<DemoContact | null> {
  const path = `${CONTACTS_PATH}/${encodeURIComponent(DEMO_EMAIL)}?idProperty=email&associations=deals`;
  try {
    const contact = await request("GET", path, contactSchema);
    const dealIds = contact.associations?.deals?.results.map((deal) => deal.id) ?? [];
    // HubSpot lists a deal once per association type, so the same id can come back twice.
    return { id: contact.id, dealIds: [...new Set(dealIds)] };
  } catch (error) {
    if (error instanceof HubSpotError && error.status === 404) return null;
    throw error;
  }
}

const pipelinesSchema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      displayOrder: z.number(),
      stages: z.array(z.object({ id: z.string(), label: z.string(), displayOrder: z.number() })),
    }),
  ),
});

export type DealStage = { pipelineId: string; stageId: string; label: string };

export async function getFirstDealStage(request: HubSpotRequest): Promise<DealStage> {
  const { results } = await request("GET", DEAL_PIPELINES_PATH, pipelinesSchema);
  // HubSpot does not promise array order, only displayOrder.
  const pipeline = results.find(({ id }) => id === "default") ?? results.toSorted(byDisplayOrder)[0];
  const stage = pipeline?.stages.toSorted(byDisplayOrder)[0];
  if (!pipeline || !stage) throw new ScriptError("The HubSpot account has no deal pipeline with stages.");
  return { pipelineId: pipeline.id, stageId: stage.id, label: stage.label };
}

function byDisplayOrder(a: { displayOrder: number }, b: { displayOrder: number }): number {
  return a.displayOrder - b.displayOrder;
}

/** Expected failures print one line; anything else keeps its stack, because it is a bug or a network fault. */
export function runScript(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    const isExpected =
      error instanceof EnvError || error instanceof HubSpotError || error instanceof ScriptError;
    console.error(isExpected ? error.message : error);
    process.exitCode = 1;
  });
}
