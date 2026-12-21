import type { DealView } from "./CrmClient";

export type DealStage = { id: string; label: string; isClosed: boolean };

export type Deal = {
  id: string;
  name: string | null;
  stageId: string;
  /** ISO 8601 in UTC, so text order is time order. */
  createdAt: string;
  /** Every stage of the deal's pipeline, in order. */
  stages: readonly DealStage[];
};

/** The one move a lead's deal gets, recorded on the contact before it happens. */
export type DealTransition = { dealId: string; fromStageId: string; toStageId: string };

/**
 * Decides what is left to do and how to describe it. Both adapters use it, so the in-memory double
 * cannot drift from HubSpot. The caller records `move` first (unless it came from `recorded`) and
 * only then moves the deal: a repeated or interrupted run always targets the same stage.
 *
 * @param deals the recorded deal if there is a transition; otherwise, all the contact's deals.
 */
export function planDealMove(
  recorded: DealTransition | null,
  deals: readonly Deal[],
): { view: DealView; move: DealTransition | null } {
  // If the recorded deal was deleted, no other takes its place: this lead already had its one move.
  const deal = recorded ? deals.find(({ id }) => id === recorded.dealId) : findNewestOpenDeal(deals);
  if (!deal) return { view: { result: "no_deal", name: null, fromStage: null, toStage: null }, move: null };

  const { name, stages } = deal;
  const labelOf = (stageId: string) => stages.find(({ id }) => id === stageId)?.label ?? null;

  if (recorded) {
    const fromStage = labelOf(recorded.fromStageId);
    if (deal.stageId === recorded.fromStageId) {
      const toStage = labelOf(recorded.toStageId);
      return { view: { result: "pending_retry", name, fromStage, toStage }, move: recorded };
    }
    // Normally this is the recorded destination. If sales moved the deal elsewhere, the panel must show
    // the stage they see in the CRM, not one the deal has left or never reached.
    return { view: { result: "already_moved", name, fromStage, toStage: labelOf(deal.stageId) }, move: null };
  }

  const fromStage = labelOf(deal.stageId);
  const next = stages[stages.findIndex(({ id }) => id === deal.stageId) + 1];
  // Closing a deal, won or lost, is for a person to decide.
  if (!next || next.isClosed) {
    return { view: { result: "no_next_stage", name, fromStage, toStage: null }, move: null };
  }
  return {
    view: { result: "not_moved", name, fromStage, toStage: next.label },
    move: { dealId: deal.id, fromStageId: deal.stageId, toStageId: next.id },
  };
}

function findNewestOpenDeal(deals: readonly Deal[]): Deal | undefined {
  return deals
    .filter(({ stageId, stages }) => stages.some(({ id, isClosed }) => id === stageId && !isClosed))
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}
