import { CrmError } from "./CrmClient";

const DELAYS_MS = [500, 1_000];

/** Only for operations that can be repeated safely: a lost answer does not mean the write did not happen. */
export async function withRetry<Result>(operation: () => Promise<Result>): Promise<Result> {
  for (const delay of DELAYS_MS) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof CrmError && error.isTransient)) throw error;
    }
    // ±25 %, so that requests rejected together do not come back together.
    const jitter = 0.75 + Math.random() / 2;
    await new Promise((resolve) => setTimeout(resolve, delay * jitter));
  }
  return operation();
}
