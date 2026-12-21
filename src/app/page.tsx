"use client";

import { use, useEffect, useState } from "react";
import { ChatScreen } from "../components/ChatScreen";
import { EntryScreen } from "../components/EntryScreen";
import type { LeadResponse } from "./api/contract";
import { callApi, type ApiResult } from "./callApi";

/** Each attempt to open a conversation is a new object, also when "Restart" repeats the same contact. */
type Attempt = { contactId: string; accessCode: string };
type Outcome = { attempt: Attempt; conversationId: string; result: ApiResult<LeadResponse> };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function Page({ searchParams }: Props) {
  const { contactId = "" } = use(searchParams);
  const [attempt, setAttempt] = useState<Attempt | null>(
    typeof contactId === "string" && contactId ? { contactId, accessCode: "" } : null,
  );
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const isLoading = attempt !== null && outcome?.attempt !== attempt;

  useEffect(() => {
    if (!attempt) return;
    let isCurrent = true;
    const path = `/api/lead?contactId=${encodeURIComponent(attempt.contactId)}`;
    callApi<LeadResponse>(path, attempt.accessCode).then((result) => {
      // An answer that arrives after a newer attempt has started belongs to nobody.
      if (isCurrent) setOutcome({ attempt, conversationId: crypto.randomUUID(), result });
    });
    return () => {
      isCurrent = false;
    };
  }, [attempt]);

  if (outcome?.result.ok) {
    return (
      <ChatScreen
        key={outcome.conversationId} // A new conversation starts from an empty state.
        {...outcome.attempt}
        conversationId={outcome.conversationId}
        lead={outcome.result.data}
        isRestarting={isLoading}
        onRestart={() => setAttempt({ ...outcome.attempt })}
      />
    );
  }

  return (
    <EntryScreen
      initialContactId={attempt?.contactId ?? ""}
      isLoading={isLoading}
      error={outcome && !outcome.result.ok && !isLoading ? outcome.result.failure.error : null}
      onSubmit={(next) => {
        // So that reloading the page opens the same contact. The access code never goes in the URL.
        history.replaceState(null, "", `?${new URLSearchParams({ contactId: next.contactId })}`);
        setAttempt(next);
      }}
    />
  );
}
