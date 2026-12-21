import { ALERT, Icon } from "./Icon";
import styles from "./MessageBubble.module.css";

type Props = {
  from: "agent" | "lead";
  text: string;
  /** Present only when the message got no answer. */
  onRetry?: () => void;
};

export function MessageBubble({ from, text, onRetry }: Props) {
  return (
    <div className={`msg-in ${styles.row} ${styles[from]}`}>
      <div className={styles.bubble}>
        <span className="sr">{from === "lead" ? "You: " : "Assistant: "}</span>
        {text}
      </div>
      {onRetry && (
        <div role="alert" className={styles.failure}>
          <Icon size={16} strokeWidth={2}>{ALERT}</Icon>
          <span>We couldn’t reply to you.</span>
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
