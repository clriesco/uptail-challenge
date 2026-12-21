import styles from "./ChatHeader.module.css";
import { Icon } from "./Icon";

export function ChatHeader() {
  return (
    <div className={styles.header}>
      <h1>
        Admissions <em>assistant</em>
      </h1>
      <div className={styles.badge}>
        <Icon size={16}>
          <path d="M12 8V4H8" />
          <rect width="16" height="12" x="4" y="8" rx="2" />
          <path d="M2 14h2M20 14h2M15 13v2M9 13v2" />
        </Icon>
        <span>
          AI assistant<span className="wide-only">, not a person</span>
        </span>
      </div>
    </div>
  );
}
