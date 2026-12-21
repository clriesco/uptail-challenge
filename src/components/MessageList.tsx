import { Fragment } from "react";
import { MessageBubble } from "./MessageBubble";
import styles from "./MessageList.module.css";
import type { Turn } from "./turn";
import { TypingIndicator } from "./TypingIndicator";

type Props = { greeting: string; turns: Turn[]; onRetry: () => void };

export function MessageList({ greeting, turns, onRetry }: Props) {
  return (
    <div role="log" aria-label="Messages" className={styles.list}>
      <MessageBubble from="agent" text={greeting} />
      {/* A list that only grows at the end, so the position is a stable key. */}
      {turns.map((turn, index) => (
        <Fragment key={index}>
          <MessageBubble from="lead" text={turn.text} onRetry={turn.state === "failed" ? onRetry : undefined} />
          {turn.state === "running" && <TypingIndicator />}
          {turn.state === "done" && <MessageBubble from="agent" text={turn.reply} />}
        </Fragment>
      ))}
    </div>
  );
}
