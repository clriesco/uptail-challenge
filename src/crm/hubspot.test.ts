import { describe, expect, it } from "vitest";
import { evaluate } from "../domain/qualification";
import type { LeadProfile } from "../domain/types";
import { HubSpotCrm } from "./hubspot";

const CONTACT_ID = "1";

const QUALIFIED: LeadProfile = {
  priorStudies: "bachiller",
  program: "data_analytics",
  programOther: null,
  availability: "morning",
  needsFinancialSupport: false,
  city: null,
};

type FakeDeal = { id: string; dealstage: string; createdate: string };

/** HubSpot's HTTP API over in-memory state, so the tests check where things end up, not which calls were made. */
class FakeHubSpot {
  contact: Record<string, string | null> = { firstname: "Lucía", email: "private@example.com" };
  deals: FakeDeal[] = [deal("10", "new")];
  /** Makes one kind of request fail with this status until it is cleared. */
  failure: { method: string; path: string; status: number } | null = null;
  readonly writes: string[] = [];

  readonly fetch: typeof fetch = async (input, init) => {
    const { pathname: path } = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;

    if (this.failure && method === this.failure.method && path.includes(this.failure.path)) {
      return Response.json({ message: "Simulated failure" }, { status: this.failure.status });
    }
    if (path.endsWith("/deals/batch/read")) {
      const ids = body.inputs.map(({ id }: { id: string }) => id);
      const found = this.deals.filter(({ id }) => ids.includes(id));
      return Response.json({
        results: found.map(({ id, ...rest }) => ({
          id,
          properties: { dealname: `Deal ${id}`, pipeline: "default", ...rest },
        })),
      });
    }
    if (path.includes("/pipelines/")) return Response.json(PIPELINE);

    const id = path.split("/").at(-1) ?? "";
    if (path.includes("/deals/")) {
      const target = this.deals.find((candidate) => candidate.id === id);
      if (!target) return new Response("<html>Not found</html>", { status: 404 });
      target.dealstage = body.properties.dealstage;
      this.writes.push(`deal ${id} -> ${target.dealstage}`);
      return Response.json({ id });
    }
    if (id !== CONTACT_ID) return new Response("<html>Not found</html>", { status: 404 });
    if (method === "PATCH") {
      Object.assign(this.contact, body.properties);
      this.writes.push("contact");
    }
    return Response.json({
      id,
      properties: this.contact,
      associations: this.deals.length > 0 ? { deals: { results: this.deals.flatMap((d) => [d, d]) } } : undefined,
    });
  };

  crm(): HubSpotCrm {
    return new HubSpotCrm("test-token", this.fetch);
  }

  stageOf(id: string): string | undefined {
    return this.deals.find((candidate) => candidate.id === id)?.dealstage;
  }
}

function deal(id: string, dealstage: string, createdate = "2026-01-01T00:00:00Z"): FakeDeal {
  return { id, dealstage, createdate };
}

// Out of order on purpose: only displayOrder counts.
const PIPELINE = {
  id: "default",
  displayOrder: 0,
  stages: [
    stage("won", 3, true),
    stage("contacted", 1),
    stage("new", 0),
    stage("offer", 2),
    stage("lost", 4, true),
  ],
};

function stage(id: string, displayOrder: number, isClosed = false) {
  return { id, label: `Stage ${id}`, displayOrder, metadata: { isClosed: String(isClosed) } };
}

describe("advanceDealStage", () => {
  it("moves the deal one stage, and only once however often it is repeated", async () => {
    const hubspot = new FakeHubSpot();

    expect(await hubspot.crm().advanceDealStage(CONTACT_ID)).toEqual({
      result: "moved",
      name: "Deal 10",
      fromStage: "Stage new",
      toStage: "Stage contacted",
    });
    expect(await hubspot.crm().advanceDealStage(CONTACT_ID)).toMatchObject({ result: "already_moved" });

    expect(hubspot.writes).toEqual(["contact", "deal 10 -> contacted"]);
  });

  it("repairs an interrupted move, towards the same stage", async () => {
    const hubspot = new FakeHubSpot();
    hubspot.failure = { method: "PATCH", path: "/deals/", status: 400 };

    await expect(hubspot.crm().advanceDealStage(CONTACT_ID)).rejects.toMatchObject({ name: "CrmError" });
    expect(hubspot.stageOf("10")).toBe("new");
    expect((await hubspot.crm().getLead(CONTACT_ID))?.deal.result).toBe("pending_retry");

    hubspot.failure = null;
    // A newer deal must not steal the move that was already recorded for the first one.
    hubspot.deals.push(deal("11", "new", "2026-02-01T00:00:00Z"));
    expect(await hubspot.crm().advanceDealStage(CONTACT_ID)).toMatchObject({ result: "moved" });
    expect(hubspot.stageOf("10")).toBe("contacted");
    expect(hubspot.stageOf("11")).toBe("new");
  });

  it("does not move the deal when the transition cannot be recorded first", async () => {
    const hubspot = new FakeHubSpot();
    hubspot.failure = { method: "PATCH", path: "/contacts/", status: 400 };

    await expect(hubspot.crm().advanceDealStage(CONTACT_ID)).rejects.toMatchObject({ name: "CrmError" });

    expect(hubspot.stageOf("10")).toBe("new");
  });

  it("reaches the same stage when two requests run at the same time", async () => {
    const hubspot = new FakeHubSpot();

    await Promise.all([hubspot.crm().advanceDealStage(CONTACT_ID), hubspot.crm().advanceDealStage(CONTACT_ID)]);

    expect(hubspot.stageOf("10")).toBe("contacted");
  });

  it("does not advance twice when another request moves the deal between its two reads", async () => {
    const hubspot = new FakeHubSpot();
    let hasRaced = false;
    const slowRequest = new HubSpotCrm("test-token", async (input, init) => {
      // It has read the contact, with no transition. The other request does everything before it reads the deals.
      if (!hasRaced && String(input).includes("/deals/batch/read")) {
        hasRaced = true;
        await hubspot.crm().advanceDealStage(CONTACT_ID);
      }
      return hubspot.fetch(input, init);
    });

    expect(await slowRequest.advanceDealStage(CONTACT_ID)).toMatchObject({ result: "already_moved" });
    expect(hubspot.writes).toEqual(["contact", "deal 10 -> contacted"]);
  });

  it("leaves a deal alone once sales has moved it further", async () => {
    const hubspot = new FakeHubSpot();
    await hubspot.crm().advanceDealStage(CONTACT_ID);
    hubspot.deals = [deal("10", "offer")];

    expect(await hubspot.crm().advanceDealStage(CONTACT_ID)).toMatchObject({
      result: "already_moved",
      toStage: "Stage offer",
    });
    expect(hubspot.stageOf("10")).toBe("offer");
  });

  it("picks the newest open deal", async () => {
    const hubspot = new FakeHubSpot();
    hubspot.deals = [
      deal("10", "new", "2026-01-01T00:00:00Z"),
      deal("11", "new", "2026-02-01T00:00:00Z"),
      deal("12", "won", "2026-03-01T00:00:00Z"),
    ];

    await hubspot.crm().advanceDealStage(CONTACT_ID);

    expect(hubspot.deals.map(({ dealstage }) => dealstage)).toEqual(["new", "contacted", "won"]);
  });

  it.each<[string, FakeDeal[], string]>([
    ["there is no deal", [], "no_deal"],
    ["every deal is closed", [deal("10", "won")], "no_deal"],
    ["the next stage is closed", [deal("10", "offer")], "no_next_stage"],
  ])("writes nothing when %s", async (_, deals, result) => {
    const hubspot = new FakeHubSpot();
    hubspot.deals = deals;

    expect(await hubspot.crm().advanceDealStage(CONTACT_ID)).toMatchObject({ result });

    expect(hubspot.writes).toEqual([]);
  });
});

describe("getLead and saveLeadProfile", () => {
  it("reads back what was saved, without exposing personal data", async () => {
    const hubspot = new FakeHubSpot();
    const saved = await hubspot.crm().saveLeadProfile(CONTACT_ID, QUALIFIED, evaluate(QUALIFIED));

    const lead = await hubspot.crm().getLead(CONTACT_ID);

    expect(lead).toMatchObject({ firstName: "Lucía", profile: QUALIFIED, status: "qualified", properties: saved });
    expect(lead?.deal).toMatchObject({ result: "not_moved", toStage: "Stage contacted" });
    expect(JSON.stringify(lead)).not.toContain("private@example.com");
  });

  it("returns null for a contact that does not exist, even when the 404 is not JSON", async () => {
    expect(await new FakeHubSpot().crm().getLead("404")).toBeNull();
  });

  it.each([
    [401, "auth"],
    [400, "unavailable"],
  ])("reports HTTP %i as %s, without retrying", async (status, kind) => {
    const hubspot = new FakeHubSpot();
    hubspot.failure = { method: "GET", path: "/contacts/", status };
    const crm = hubspot.crm();

    await expect(crm.getLead(CONTACT_ID)).rejects.toMatchObject({ name: "CrmError", kind });

    expect(crm.calls).toEqual([{ operation: "GET contact", status, latencyMs: expect.any(Number) }]);
  });

  it("never lets the token into an error message", async () => {
    const crm = new HubSpotCrm("test-token", async (_input, init) => {
      throw new TypeError(`bad header ${JSON.stringify(init?.headers)}`);
    });

    const error = await crm.saveLeadProfile(CONTACT_ID, QUALIFIED, evaluate(QUALIFIED)).catch((e: unknown) => e);

    expect(error).toMatchObject({ name: "CrmError", kind: "unavailable", status: null });
    expect(String(error)).not.toContain("test-token");
  });
});
