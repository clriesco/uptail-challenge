import { expect, it } from "vitest";
import { InMemoryCrm } from "./inMemory";

// The rules of the move are tested on HubSpotCrm. These cover what the double adds: its own state and failures.
it("moves the deal once, and repairs a move that failed", async () => {
  const crm = new InMemoryCrm();

  crm.failing.move = true;
  await expect(crm.advanceDealStage("1")).rejects.toMatchObject({ name: "CrmError" });
  expect(crm.dealMoves).toBe(0);

  crm.failing.move = false;
  expect(await crm.advanceDealStage("1")).toMatchObject({ result: "moved" });
  expect(await crm.advanceDealStage("1")).toMatchObject({ result: "already_moved" });
  expect(crm.dealMoves).toBe(1);
  expect(crm.deals[0]?.stageId).toBe("qualifiedtobuy");
});

it("does not share the default deal between instances", async () => {
  await new InMemoryCrm().advanceDealStage("1");

  expect((await new InMemoryCrm().getLead("1"))?.deal.result).toBe("not_moved");
});
