import { ACCESS_CODE_HEADER, type ApiErrorCode, type ErrorResponse } from "./api/contract";

export type ApiFailure = Pick<ErrorResponse, "saved"> & {
  error: { code: ApiErrorCode | "network_error"; message: string };
};

export type ApiResult<Data> = { ok: true; data: Data } | { ok: false; failure: ApiFailure };

/** Never rejects: a lost connection is one more failure that the screen has to show. */
export async function callApi<Data>(path: string, accessCode: string, body?: object): Promise<ApiResult<Data>> {
  try {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: accessCode ? { [ACCESS_CODE_HEADER]: accessCode } : {},
      body: body && JSON.stringify(body),
      cache: "no-store",
    });
    const payload = await response.json();
    return response.ok ? { ok: true, data: payload } : { ok: false, failure: payload };
  } catch {
    const message = "We can't reach the server. Check your connection and try again.";
    return { ok: false, failure: { saved: null, error: { code: "network_error", message } } };
  }
}
