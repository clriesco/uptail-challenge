import type { Decision, QualificationStatus } from "../domain/types";
import styles from "./DecisionCard.module.css";
import { CHECK, CROSS, DOTS, Icon } from "./Icon";
import { RULE_TEXTS, STATUS_TITLES } from "./labels";

const STATUS_ICONS = { in_progress: DOTS, qualified: CHECK, not_qualified: CROSS };
const list = new Intl.ListFormat("en");

type Props = {
  decision: Decision;
  /** Only when this turn changed the status. */
  previousStatus: QualificationStatus | null;
};

export function DecisionCard({ decision, previousStatus }: Props) {
  // Leaving "in progress" is the normal way forward. Leaving a final status is a correction.
  const isCorrection = previousStatus !== null && previousStatus !== "in_progress";

  return (
    <section aria-label="Decision" aria-live="polite" className={`${styles.card} ${styles[decision.status]}`}>
      <div className={styles.top}>
        <span className={styles.label}>Decision</span>
        <span>Decided by code</span>
      </div>
      <div className={styles.status}>
        <h2>{STATUS_TITLES[decision.status]}</h2>
        <span className={styles.icon}>
          <Icon size={19} strokeWidth={2}>{STATUS_ICONS[decision.status]}</Icon>
        </span>
      </div>
      <p>{explain(decision)}</p>
      {isCorrection && (
        <p>
          Recalculated this turn. Before: <s>{STATUS_TITLES[previousStatus]}</s>
        </p>
      )}
    </section>
  );
}

function explain({ status, rules, missing }: Decision): string {
  switch (status) {
    case "qualified":
      return "All four client rules pass.";
    case "not_qualified":
      return rules
        .filter(({ state }) => state === "fail")
        .map(({ id }) => RULE_TEXTS[id].failReason)
        .join(" ");
    case "in_progress": {
      if (missing.length === rules.length) return "No facts yet. All four rules are waiting.";
      const names = missing.map((id) => RULE_TEXTS[id].label.toLowerCase());
      return `${rules.length - missing.length} of ${rules.length} rules resolved. Missing: ${list.format(names)}.`;
    }
  }
}
