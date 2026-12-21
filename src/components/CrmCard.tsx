import type { ContactProperty } from "../agent/trace";
import type { DealView } from "../crm/CrmClient";
import styles from "./CrmCard.module.css";
import { ALERT, Icon } from "./Icon";

/** They change with almost every answer, so the old value would be noise. */
const WITHOUT_PREVIOUS = ["lq_decision_reason", "lq_decided_at"];

type Props = {
  contactId: string;
  properties: ContactProperty[];
  deal: DealView;
  highlightChanges: boolean;
  isUntouched: boolean;
};

export function CrmCard({ contactId, properties, deal, highlightChanges, isUntouched }: Props) {
  const isChanged = (property: ContactProperty) => highlightChanges && property.changed;

  return (
    <div className={styles.card}>
      <div className={styles.block}>
        <div className={styles.heading}>
          <strong>
            Contact <span className="muted">{contactId}</span>
          </strong>
          <small>
            {isUntouched ? "Loaded, nothing written yet" : properties.some(isChanged) ? "Highlighted: this turn" : ""}
          </small>
        </div>
        {properties.map((property) => (
          <div key={property.name} className={`${styles.property} ${isChanged(property) ? "changed" : ""}`}>
            <span className="muted">{property.name}</span>
            <span>
              {isChanged(property) && property.previous && !WITHOUT_PREVIOUS.includes(property.name) && (
                <s>{property.previous}</s>
              )}
              {property.value ?? "–"}
              {isChanged(property) && <span className="sr"> (updated this turn)</span>}
            </span>
          </div>
        ))}
      </div>
      <Deal deal={deal} />
    </div>
  );
}

function Deal({ deal: { result, name, fromStage, toStage } }: { deal: DealView }) {
  const hasMoved = result === "moved" || result === "already_moved";

  return (
    <div className={styles.block}>
      <div className={styles.heading}>
        <strong>
          Deal <span className="muted">{name}</span>
        </strong>
        <span className={`${styles.result} ${styles[result]}`}>{result.replaceAll("_", " ")}</span>
      </div>
      {result === "no_deal" ? (
        <p className={styles.note}>This contact has no open deal. The result is saved on the contact only.</p>
      ) : (
        <>
          <div className={styles.path} data-moved={hasMoved}>
            <span className={styles.from}>{fromStage ?? "–"}</span>
            {toStage && (
              <>
                <svg aria-hidden="true" viewBox="0 0 60 10" preserveAspectRatio="xMaxYMid slice" className={styles.arrow}>
                  <path d="M-400 5H58M54 1.5 58 5l-4 3.5" />
                </svg>
                <span className={styles.to}>{toStage}</span>
              </>
            )}
          </div>
          {result === "pending_retry" ? (
            <div className={styles.retry}>
              <Icon size={16} strokeWidth={2}>{ALERT}</Icon>
              <span>The move did not finish. The contact is saved, and the move is tried again on the next turn.</span>
            </div>
          ) : (
            <p className={styles.note}>
              {hasMoved ? `Current stage: ${toStage ?? "–"}` : `Current stage: ${fromStage ?? "–"}. Next: ${toStage ?? "none"}`}
            </p>
          )}
        </>
      )}
    </div>
  );
}
