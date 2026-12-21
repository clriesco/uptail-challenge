import { useRef, useState, useSyncExternalStore } from "react";
import type { ChatRequest, ChatResponse, LeadResponse } from "../app/api/contract";
import { callApi } from "../app/callApi";
import { ChatHeader } from "./ChatHeader";
import styles from "./ChatScreen.module.css";
import { Composer } from "./Composer";
import { Icon } from "./Icon";
import { PROGRAM_NAMES } from "./labels";
import { MessageList } from "./MessageList";
import { TracePanel } from "./TracePanel";
import type { DoneTurn, Turn } from "./turn";

/** The same width as in TracePanel.module.css: below it, the panel covers the chat instead of sharing the row. */
const SIDE_BY_SIDE = "(min-width: 1100px)";

type Props = {
  contactId: string;
  accessCode: string;
  conversationId: string;
  lead: LeadResponse;
  isRestarting: boolean;
  onRestart: () => void;
};

export function ChatScreen({ contactId, accessCode, conversationId, lead, isRestarting, onRestart }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const last = turns.at(-1);
  const isRunning = last?.state === "running";
  const completed = turns.filter((turn): turn is DoneTurn => turn.state === "done");

  /** A failed turn is not in `completed`, so sending its text again replaces it. */
  async function send(text: string) {
    setTurns([...completed, { state: "running", text }]);
    const history = completed.flatMap((turn): ChatRequest["messages"] => [
      { role: "user", text: turn.text },
      { role: "assistant", text: turn.reply },
    ]);
    const request: ChatRequest = {
      contactId,
      conversationId,
      returning: lead.returning,
      messages: [...history, { role: "user", text }],
    };
    const result = await callApi<ChatResponse>("/api/chat", accessCode, request);
    setTurns([
      ...completed,
      result.ok ? { state: "done", text, ...result.data } : { state: "failed", text, failure: result.failure },
    ]);
  }

  const isSideBySide = useSyncExternalStore(watchWidth, () => matchMedia(SIDE_BY_SIDE).matches, () => true);
  const [chosen, setChosen] = useState<boolean | null>(null); // Until someone chooses, the width decides.
  const isPanelOpen = chosen ?? isSideBySide;
  const panelSwitch = useRef<HTMLButtonElement>(null);
  const closePanel = () => {
    setChosen(false);
    panelSwitch.current?.focus();
  };

  return (
    <div
      className={styles.screen}
      onKeyDown={(event) => {
        if (event.key === "Escape" && isPanelOpen && !isSideBySide) closePanel();
      }}
    >
      <main className={styles.chat}>
        <div className={styles.aurora} aria-hidden="true" />

        <header className={styles.bar}>
          <span className={`brand ${styles.brand}`}>Demo School</span>
          {lead.firstName && <span className={`wide-only ${styles.lead}`}>{lead.firstName}</span>}
          <div className={styles.actions}>
            <button
              type="button"
              className={`btn-quiet ${styles.action}`}
              aria-label="Restart conversation"
              disabled={isRestarting || isRunning} // The turn may still write what the new conversation would read.
              onClick={onRestart}
            >
              <Icon size={17}>
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </Icon>
              <span className="wide-only">Restart</span>
            </button>
            <button
              ref={panelSwitch}
              type="button"
              role="switch"
              aria-checked={isPanelOpen}
              className={`btn-quiet ${styles.action}`}
              onClick={() => setChosen(!isPanelOpen)}
            >
              Agent trace
              <span className={styles.track} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className={styles.heading}>
          <ChatHeader />
        </div>

        <div className={`scroll ${styles.messages}`} tabIndex={0} role="region" aria-label="Conversation">
          <div className={styles.column}>
            <MessageList greeting={lead.greeting} turns={turns} onRetry={() => last && send(last.text)} />
            {turns.length === 0 && !lead.returning && (
              <div role="group" aria-label="Programs" className={styles.chips}>
                {Object.values(PROGRAM_NAMES).map((name) => (
                  <button type="button" key={name} onClick={() => send(`I'm interested in ${name}`)}>
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={styles.composer}>
          <Composer
            isBusy={isRunning || isRestarting}
            isBlocked={last?.state === "failed"}
            isLimitReached={completed.length >= lead.trace.maxTurns}
            onSend={send}
          />
        </div>
      </main>

      {isPanelOpen && (
        <>
          <button type="button" className={styles.scrim} aria-label="Hide Agent trace" tabIndex={-1} onClick={closePanel} />
          <TracePanel contactId={contactId} lead={lead} turns={turns} coversChat={!isSideBySide} onClose={closePanel} />
        </>
      )}
    </div>
  );
}

function watchWidth(onChange: () => void) {
  const query = matchMedia(SIDE_BY_SIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
