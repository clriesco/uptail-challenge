import type { Decision, LeadProfile } from "../domain/types";
import { CHECK, CROSS, Icon } from "./Icon";
import { RULE_TEXTS } from "./labels";
import styles from "./RuleRow.module.css";

type Props = Decision["rules"][number] & { profile: LeadProfile; previousProfile: LeadProfile };

export function RuleRow({ id, state, profile, previousProfile }: Props) {
  const { label, need, describe } = RULE_TEXTS[id];
  const value = describe(profile);
  const previous = describe(previousProfile);
  const hasChanged = value !== previous;

  return (
    <div className={styles.row}>
      <span className={`${styles.icon} ${styles[state]}`}>
        {state !== "pending" && <Icon size={13} strokeWidth={2.5}>{state === "pass" ? CHECK : CROSS}</Icon>}
      </span>
      <div className={styles.rule}>
        <div>{label}</div>
        <small>{need}</small>
      </div>
      <div className={styles.result}>
        {value && (
          <div>
            {hasChanged && previous && <s>{previous}</s>}
            <span className={`${styles.value} ${hasChanged ? "changed" : ""}`}>{value}</span>
          </div>
        )}
        <small>{state}</small>
      </div>
    </div>
  );
}
