import { z } from "zod";
import type { Decision, LeadProfile } from "../domain/types";
import { CrmError, type CrmCall, type CrmClient, type CrmProperties, type DealView, type Lead } from "./CrmClient";
import { planDealMove, type Deal } from "./dealTransition";
import {
  CONTACT_PROPERTIES,
  fromProfile,
  fromTransition,
  toCrmProperties,
  toLead,
  toTransition,
} from "./hubspotMapper";
import { withRetry } from "./withRetry";

const BASE_URL = "https://api.hubapi.com";
const TIMEOUT_MS = 8_000;

export const HUBSPOT_API_VERSION = "2026-09";
export const CONTACTS_PATH = `/crm/objects/${HUBSPOT_API_VERSION}/contacts`;
export const DEALS_PATH = `/crm/objects/${HUBSPOT_API_VERSION}/deals`;
export const DEAL_PIPELINES_PATH = `/crm/pipelines/${HUBSPOT_API_VERSION}/deals`;

export type HubSpotRequest = <Schema extends z.ZodType>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  responseSchema: Schema,
  body?: unknown,
) => Promise<z.output<Schema>>;

/** One attempt, no retries: the setup script uses it to create records, which is not safe to repeat. */
export function createHubSpotRequest(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
  onCall?: (status: number | null, latencyMs: number) => void,
): HubSpotRequest {
  return async (method, path, responseSchema, body) => {
    const startedAt = performance.now();
    const report = (status: number | null) => onCall?.(status, Math.round(performance.now() - startedAt));

    let response: Response;
    let text: string;
    try {
      response = await fetchFn(`${BASE_URL}${path}`, {
        method,
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await response.text();
    } catch (error) {
      report(null);
      // The original message is left out because fetch can quote a malformed header, token included.
      const reason = error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network error";
      throw new CrmError(null, `HubSpot did not answer ${method} ${path}: ${reason}`);
    }
    report(response.status);

    const payload = parseJson(text);
    if (!response.ok) {
      const error = z.object({ message: z.string() }).safeParse(payload);
      const detail = error.success ? error.data.message : "no error message in the response";
      throw new CrmError(response.status, `HubSpot answered ${response.status} to ${method} ${path}: ${detail}`);
    }
    const result = responseSchema.safeParse(payload);
    if (!result.success) {
      const problems = z.prettifyError(result.error);
      throw new CrmError(response.status, `Unexpected HubSpot response to ${method} ${path}: ${problems}`);
    }
    return result.data;
  };
}

/** Some HubSpot 404 pages are HTML. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const contactSchema = z
  .object({
    id: z.string(),
    properties: z.record(z.string(), z.string().nullable()),
    associations: z
      .object({ deals: z.object({ results: z.array(z.object({ id: z.string() })) }).optional() })
      .optional(),
  })
  .transform(({ id, properties, associations }) => ({
    id,
    properties,
    // HubSpot lists a deal once per association type, so the same id can come back twice.
    dealIds: [...new Set(associations?.deals?.results.map((deal) => deal.id))],
  }));

export const pipelineSchema = z.object({
  id: z.string(),
  displayOrder: z.number(),
  stages: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        displayOrder: z.number(),
        metadata: z.object({ isClosed: z.string().optional() }),
      }),
    )
    // HubSpot does not promise array order, only displayOrder.
    .transform((stages) =>
      stages
        .toSorted((a, b) => a.displayOrder - b.displayOrder)
        .map(({ id, label, metadata }) => ({ id, label, isClosed: metadata.isClosed === "true" })),
    ),
});

const DEAL_PROPERTIES = ["dealname", "dealstage", "pipeline", "createdate"];

/** Ids that do not exist are left out of `results`, and the status is 207 instead of 200. */
const dealsSchema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      properties: z.object({
        dealname: z.string().nullable(),
        dealstage: z.string(),
        pipeline: z.string(),
        createdate: z.string().nullable(),
      }),
    }),
  ),
});

/** Create one per incoming request, so that `calls` holds only what that request did. */
export class HubSpotCrm implements CrmClient {
  readonly #accessToken: string;
  readonly #fetch: typeof fetch;
  readonly #calls: CrmCall[] = [];

  constructor(accessToken: string, fetchFn: typeof fetch = fetch) {
    this.#accessToken = accessToken;
    this.#fetch = fetchFn;
  }

  get calls(): readonly CrmCall[] {
    return this.#calls;
  }

  async getLead(contactId: string): Promise<Lead | null> {
    let contact;
    try {
      contact = await this.#readContact(contactId);
    } catch (error) {
      if (error instanceof CrmError && error.kind === "not_found") return null;
      throw error;
    }
    const { view } = await this.#planDealMove(contact);
    return toLead(contactId, contact.properties, view);
  }

  async saveLeadProfile(contactId: string, profile: LeadProfile, decision: Decision): Promise<CrmProperties> {
    const { properties } = await this.#updateContact(contactId, fromProfile(profile, decision, new Date()));
    return toCrmProperties(properties);
  }

  async advanceDealStage(contactId: string): Promise<DealView> {
    const { recorded, move, view } = await this.#planDealMove(await this.#readContact(contactId));
    if (!move) return view;

    // This order is what makes the operation safe to repeat: see planDealMove.
    if (!recorded) {
      // Another request may have moved the deal between the two reads above, and then `move` would be a
      // second step. A transition is always recorded before its deal moves, so if there is still none, the
      // stage that was read is the original one.
      const { properties } = await this.#readContact(contactId);
      if (toTransition(properties)) return this.advanceDealStage(contactId);
      await this.#updateContact(contactId, fromTransition(move));
    }
    await this.#call("deal", "PATCH", `${DEALS_PATH}/${move.dealId}`, z.object({ id: z.string() }), {
      properties: { dealstage: move.toStageId },
    });
    return { ...view, result: "moved" };
  }

  async #planDealMove(contact: z.output<typeof contactSchema>) {
    const recorded = toTransition(contact.properties);
    const deals = await this.#readDeals(recorded ? [recorded.dealId] : contact.dealIds);
    return { recorded, ...planDealMove(recorded, deals) };
  }

  #readContact(contactId: string) {
    const query = `properties=${CONTACT_PROPERTIES.join(",")}&associations=deals`;
    return this.#call("contact", "GET", `${contactPath(contactId)}?${query}`, contactSchema);
  }

  #updateContact(contactId: string, properties: Record<string, string>) {
    return this.#call("contact", "PATCH", contactPath(contactId), contactSchema, { properties });
  }

  async #readDeals(dealIds: string[]): Promise<Deal[]> {
    if (dealIds.length === 0) return [];
    const { results } = await this.#call("deals batch read", "POST", `${DEALS_PATH}/batch/read`, dealsSchema, {
      inputs: dealIds.map((id) => ({ id })),
      properties: DEAL_PROPERTIES,
    });

    const pipelineIds = [...new Set(results.map(({ properties }) => properties.pipeline))];
    const pipelines = await Promise.all(
      pipelineIds.map((id) => this.#call("deal pipeline", "GET", `${DEAL_PIPELINES_PATH}/${id}`, pipelineSchema)),
    );

    return results.map(({ id, properties }) => ({
      id,
      name: properties.dealname || null,
      stageId: properties.dealstage,
      createdAt: properties.createdate ?? "",
      stages: pipelines.find((pipeline) => pipeline.id === properties.pipeline)?.stages ?? [],
    }));
  }

  /** Every call of this class can be repeated safely: reads, or updates that set fixed values. */
  #call<Schema extends z.ZodType>(
    target: string,
    method: "GET" | "POST" | "PATCH",
    path: string,
    responseSchema: Schema,
    body?: unknown,
  ): Promise<z.output<Schema>> {
    const request = createHubSpotRequest(this.#accessToken, this.#fetch, (status, latencyMs) =>
      this.#calls.push({ operation: `${method} ${target}`, status, latencyMs }),
    );
    return withRetry(() => request(method, path, responseSchema, body));
  }
}

function contactPath(contactId: string): string {
  return `${CONTACTS_PATH}/${encodeURIComponent(contactId)}`;
}
