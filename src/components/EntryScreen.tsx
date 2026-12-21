import { useState } from "react";
import type { ApiFailure } from "../app/callApi";
import styles from "./EntryScreen.module.css";
import { ALERT, Icon } from "./Icon";

type Props = {
  initialContactId: string;
  isLoading: boolean;
  error: ApiFailure["error"] | null;
  onSubmit: (input: { contactId: string; accessCode: string }) => void;
};

export function EntryScreen({ initialContactId, isLoading, error, onSubmit }: Props) {
  const [contactId, setContactId] = useState(initialContactId);
  const [accessCode, setAccessCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  // Once asked for, the field stays: another error must not hide the code that was already typed.
  if (error?.code === "unauthorized" && !needsCode) setNeedsCode(true);

  const isContactWrong = error?.code === "contact_not_found" || error?.code === "invalid_request";

  return (
    <main className={styles.screen}>
      <div className={styles.aurora} aria-hidden="true" />
      <div className={`brand ${styles.brand}`}>Demo School</div>
      <div className={styles.content}>
        <h1 className={styles.title}>
          Let’s talk about what you want to <em>study</em>
        </h1>
        <form
          className={styles.card}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit({ contactId: contactId.trim(), accessCode: accessCode.trim() });
          }}
        >
          <label htmlFor="contact-id">HubSpot contact ID</label>
          <div className={styles.row}>
            <input
              id="contact-id"
              inputMode="numeric"
              autoComplete="off"
              placeholder="10482"
              value={contactId}
              onChange={(event) => setContactId(event.target.value)}
              aria-invalid={isContactWrong}
              aria-describedby="contact-help"
            />
            <button type="submit" className="btn-primary" disabled={isLoading}>
              {isLoading ? "Starting…" : "Start conversation"}
            </button>
          </div>
          {needsCode && (
            <>
              <label htmlFor="access-code">Access code</label>
              <input
                id="access-code"
                type="password"
                autoComplete="off"
                value={accessCode}
                onChange={(event) => setAccessCode(event.target.value)}
                aria-invalid={error?.code === "unauthorized"}
              />
            </>
          )}
          {error && (
            <div role="alert" className={styles.error}>
              <Icon size={18}>{ALERT}</Icon>
              <span>{error.message}</span>
            </div>
          )}
          <p id="contact-help" className="muted">
            This is a demo. In production we would identify you by your WhatsApp number or a signed link.
          </p>
        </form>
      </div>
    </main>
  );
}
