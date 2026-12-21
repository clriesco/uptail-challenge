import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { MAX_MESSAGE_CHARS } from "../agent/trace";
import styles from "./Composer.module.css";
import { Icon } from "./Icon";

const MAX_HEIGHT_PX = 164;
const COUNTER_FROM = MAX_MESSAGE_CHARS * 0.9;

type Props = {
  isBusy: boolean;
  /** The last message failed: it has to be sent again before a new one. */
  isBlocked: boolean;
  isLimitReached: boolean;
  onSend: (text: string) => void;
};

export function Composer({ isBusy, isBlocked, isLimitReached, onSend }: Props) {
  const [draft, setDraft] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const text = draft.trim();
  const canSend = text !== "" && !isBusy && !isBlocked && !isLimitReached;

  // Grows with its content. Reset first, or it would never shrink.
  useLayoutEffect(() => {
    if (!area.current) return;
    area.current.style.height = "auto";
    area.current.style.height = `${Math.min(area.current.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [draft]);

  function submit() {
    if (!canSend) return;
    onSend(text);
    setDraft("");
    area.current?.focus();
  }

  function handleKey(event: KeyboardEvent) {
    // While composing an accent or a Japanese word, Enter confirms the character.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <>
      {isLimitReached && (
        <p role="status" className={styles.limit}>
          This conversation has reached its message limit, so you can’t send more messages here.
        </p>
      )}
      <div className={styles.field} data-disabled={isLimitReached}>
        <textarea
          ref={area}
          className="scroll"
          rows={1}
          maxLength={MAX_MESSAGE_CHARS}
          aria-label="Your message"
          placeholder={
            isLimitReached
              ? "Conversation ended"
              : isBlocked
                ? "Retry the previous message to continue"
                : "Type your message"
          }
          value={draft}
          disabled={isLimitReached}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKey}
        />
        {draft.length >= COUNTER_FROM && (
          <span className={styles.count} data-full={draft.length >= MAX_MESSAGE_CHARS} aria-live="polite">
            <span className="sr">Characters used: </span>
            {draft.length} / {MAX_MESSAGE_CHARS}
          </span>
        )}
        <button type="button" className="btn-primary" aria-label="Send message" disabled={!canSend} onClick={submit}>
          <Icon size={20}>
            <path d="m5 12 7-7 7 7M12 19V5" />
          </Icon>
        </button>
      </div>
    </>
  );
}
