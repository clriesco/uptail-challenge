import styles from "./TypingIndicator.module.css";

export function TypingIndicator() {
  return (
    <div className={`msg-in ${styles.bubble}`}>
      <span className="sr">The assistant is typing</span>
      <span className={styles.dot} />
      <span className={styles.dot} />
      <span className={styles.dot} />
    </div>
  );
}
