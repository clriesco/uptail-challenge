import type { ReactNode } from "react";
import type { TurnTrace as Trace } from "../agent/trace";
import type { ApiFailure } from "../app/callApi";
import { Icon } from "./Icon";
import styles from "./TurnTrace.module.css";
import type { Turn } from "./turn";

type Props = { number: number; turn: Turn; isLast: boolean };

export function TurnTrace({ number, turn, isLast }: Props) {
  return (
    // The browser opens and closes it. React only sets `open` when `isLast` changes, so a choice is respected.
    <details className={styles.turn} open={isLast}>
      <summary className="btn-quiet">
        <strong>Turn {number}</strong>
        <span className={styles.text}>{turn.text}</span>
        <span className={styles.meta} data-failed={turn.state === "failed"}>
          {turn.state === "done" ? formatMs(turn.trace.latencyMs) : turn.state === "running" ? "Running" : "Error"}
        </span>
        <Icon size={16}>
          <path d="m6 9 6 6 6-6" />
        </Icon>
      </summary>
      <div className={styles.body}>
        {turn.state === "running" && <p className="muted">Turn in progress. The reply and its trace arrive together.</p>}
        {turn.state === "failed" && <Failure {...turn.failure} />}
        {turn.state === "done" && <Details trace={turn.trace} />}
      </div>
    </details>
  );
}

function Failure({ saved, error }: ApiFailure) {
  const written =
    saved === false
      ? "Nothing was written to HubSpot."
      : saved
        ? "Part of the turn was already written to HubSpot, and writing it again is safe."
        : "It is not known whether anything was written to HubSpot. Writing it again is safe.";
  return (
    <div className={styles.failure}>
      <strong>{error.message}</strong>
      <code>{error.code}</code>
      <p>{written} The turn runs again when the lead retries.</p>
    </div>
  );
}

function Details({ trace }: { trace: Trace }) {
  const { toolCalls, decision, usage } = trace;
  const { rules, missing, status } = decision;

  return (
    <>
      <div>
        <h4>
          <span className={styles.llm}>LLM</span> Extracts
        </h4>
        {toolCalls.length === 0 && <p className="muted">No tool call. The model found nothing to record in this message.</p>}
        {toolCalls.map(({ args }, index) => (
          <Arguments key={index} args={args} />
        ))}
      </div>
      <div>
        <h4>
          <span className={styles.code}>Code</span> Validates, decides, writes
        </h4>
        {toolCalls.map(({ valid, errors }, index) => (
          <Step key={index} label="Validation" result={valid ? "ok" : "rejected"} isFailure={!valid}>
            {errors?.join(". ") ?? "Arguments match the schema"}
          </Step>
        ))}
        <Step label="Decision" result={`${rules.length - missing.length} of ${rules.length} rules`}>
          {status}
        </Step>
        <CrmSteps calls={trace.crmCalls} />
      </div>
      <div className={styles.tokens}>
        <span>
          Input <b>{formatNumber(usage.inputTokens + usage.cacheWriteTokens)}</b>
        </span>
        <span>
          Cached <b>{formatNumber(usage.cacheReadTokens)}</b>
        </span>
        <span>
          Output <b>{formatNumber(usage.outputTokens)}</b>
        </span>
        <span>tokens</span>
      </div>
    </>
  );
}

/** What the model sent, before validation: it can have any shape. */
function Arguments({ args }: { args: unknown }) {
  const isObject = typeof args === "object" && args !== null;
  return (
    <div className={styles.arguments}>
      update_lead_profile({isObject ? "{" : JSON.stringify(args)}
      {isObject &&
        Object.entries(args).map(([name, value]) => (
          <div key={name} data-empty={value === null}>
            {name}: {JSON.stringify(value)},
          </div>
        ))}
      {isObject && "}"})
    </div>
  );
}

/** Writes and failures one by one; the reads that every turn repeats, in a single line. */
function CrmSteps({ calls }: { calls: Trace["crmCalls"] }) {
  const isRead = ({ operation }: Trace["crmCalls"][number]) => !operation.startsWith("PATCH");
  const hasFailed = ({ status }: Trace["crmCalls"][number]) => status === null || status >= 400;
  const reads = calls.filter((call) => isRead(call) && !hasFailed(call));
  const others = calls.filter((call) => !reads.includes(call));

  return (
    <>
      <Step label="HubSpot" result={formatMs(reads.reduce((total, { latencyMs }) => total + latencyMs, 0))}>
        {reads.length} reads
      </Step>
      {others.map((call, index) => (
        <Step
          key={index}
          label=""
          result={`${hasFailed(call) ? "failed " : ""}${call.status ?? "no answer"} · ${formatMs(call.latencyMs)}`}
          isFailure={hasFailed(call)}
        >
          {call.operation}
        </Step>
      ))}
      {!calls.some((call) => !isRead(call)) && <Step label="">Nothing to write</Step>}
    </>
  );
}

type StepProps = { label: string; result?: string; isFailure?: boolean; children: ReactNode };

function Step({ label, result, isFailure = false, children }: StepProps) {
  return (
    <div className={styles.step}>
      <span className="muted">{label}</span>
      <span>{children}</span>
      <span data-failed={isFailure}>{result}</span>
    </div>
  );
}

function formatNumber(value: number): string {
  return value.toLocaleString("en-US");
}

function formatMs(value: number): string {
  return `${formatNumber(value)} ms`;
}
