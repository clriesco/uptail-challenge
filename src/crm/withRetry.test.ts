import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CrmError } from "./CrmClient";
import { withRetry } from "./withRetry";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Fails with each status in turn and then succeeds. */
async function run(statuses: (number | null)[]) {
  let attempts = 0;
  const outcome = withRetry(async () => {
    const status = statuses[attempts++];
    if (status !== undefined) throw new CrmError(status, "Simulated failure");
    return "done";
  }).catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return { outcome: await outcome, attempts };
}

it.each([429, 500, 503, null])("tries again after %s", async (status) => {
  expect(await run([status])).toEqual({ outcome: "done", attempts: 2 });
});

it("gives up after three attempts", async () => {
  expect(await run([503, 503, 503])).toMatchObject({ outcome: { name: "CrmError", status: 503 }, attempts: 3 });
});

it.each([400, 401, 404])("does not repeat a %s, because the answer would be the same", async (status) => {
  expect(await run([status])).toMatchObject({ outcome: { status }, attempts: 1 });
});
