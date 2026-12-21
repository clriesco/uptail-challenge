import type { ReactNode } from "react";
import type { LeadResponse } from "../app/api/contract";
import { CrmCard } from "./CrmCard";
import { DecisionCard } from "./DecisionCard";
import { CROSS, Icon } from "./Icon";
import { RuleRow } from "./RuleRow";
import styles from "./TracePanel.module.css";
import type { Turn } from "./turn";
import { TurnTrace } from "./TurnTrace";

type Props = {
  contactId: string;
  lead: LeadResponse;
  turns: Turn[];
  /** On narrow screens, where the keyboard has to move into the panel when it opens. */
  coversChat: boolean;
  onClose: () => void;
};

export function TracePanel({ contactId, lead, turns, coversChat, onClose }: Props) {
  const lastDone = turns.findLast((turn) => turn.state === "done")?.trace;
  const { profile, decision, contactProperties, deal, model } = lastDone ?? lead.trace;
  // What changed is only news until the next message is sent.
  const news = turns.at(-1)?.state === "done" ? lastDone : undefined;
  const previousStatus = news && news.previousStatus !== decision.status ? news.previousStatus : null;

  return (
    <aside className={styles.panel} aria-label="Agent trace">
      <div className={styles.top}>
        <span>
          <strong>Agent trace</strong> <span className="muted">internal, not shown to the lead</span>
        </span>
        <button type="button" className="btn-quiet" aria-label="Hide Agent trace" autoFocus={coversChat} onClick={onClose}>
          <Icon size={18}>{CROSS}</Icon>
        </button>
      </div>

      <div className={`scroll ${styles.body}`} tabIndex={0} role="region" aria-label="Trace details">
        <DecisionCard decision={decision} previousStatus={previousStatus} />

        <Section title="Rules">
          <div className={styles.rules}>
            {decision.rules.map(({ id, state }) => (
              <RuleRow key={id} id={id} state={state} profile={profile} previousProfile={news?.previousProfile ?? profile} />
            ))}
          </div>
          <div className={styles.city}>
            <span className="muted">City, optional, not part of the decision</span>
            <span>{profile.city ?? "Not mentioned"}</span>
          </div>
        </Section>

        <Section title="HubSpot">
          <CrmCard
            contactId={contactId}
            properties={contactProperties}
            deal={deal}
            highlightChanges={news !== undefined}
            isUntouched={turns.length === 0}
          />
        </Section>

        <Section title="Turns">
          {turns.length === 0 && <p className={`muted ${styles.empty}`}>No turns yet. The first one appears when the lead writes.</p>}
          <div className={styles.turns}>
            {turns
              .map((turn, index) => (
                <TurnTrace key={index} number={index + 1} turn={turn} isLast={index === turns.length - 1} />
              ))
              .reverse()}
          </div>
        </Section>
      </div>

      <footer className={styles.footer}>
        <span>
          <span className="muted">Model</span> {model}
        </span>
        <span>
          <span className="muted">Cost</span> {describeCost(turns)}
        </span>
        <span>
          <span className="muted">Turn</span> {turns.length} / {lead.trace.maxTurns}
        </span>
      </footer>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className={styles.title}>{title}</h3>
      {children}
    </section>
  );
}

/** One unknown cost makes the total unknown: a partial sum would pass for the whole. */
function describeCost(turns: Turn[]): string {
  const costs = turns.flatMap((turn) => (turn.state === "done" ? [turn.trace.costUsd] : []));
  if (costs.includes(null)) return "unknown";
  return `$${costs.reduce<number>((total, cost) => total + (cost ?? 0), 0).toFixed(4)}`;
}
