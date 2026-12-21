import type { ChatResponse } from "../app/api/contract";
import type { ApiFailure } from "../app/callApi";

/** One message from the lead and what came of it. The chat and the panel are both drawn from this list. */
export type Turn = { text: string } & (
  | { state: "running" }
  | { state: "failed"; failure: ApiFailure }
  | ({ state: "done" } & ChatResponse)
);

export type DoneTurn = Extract<Turn, { state: "done" }>;
