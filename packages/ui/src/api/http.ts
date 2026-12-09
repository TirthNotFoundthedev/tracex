import { ACTING_USER_HEADER, ERROR_ACTOR_MISMATCH } from "./contract";

export interface FieldError {
  field: string;
  code: string;
}

/** The part of the API `Error` body the apps read (contract `Error`). */
export interface ApiError {
  code: string;
  field_errors?: FieldError[];
}

/** What every API call gives back. The UI switches on `kind` and never reads status codes. */
export type ApiResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "sessionExpired" }
  | { kind: "signedInElsewhere" }
  | { kind: "notFound" }
  | { kind: "notAllowed" }
  | { kind: "tryAgainShortly" }
  /** 409 BUSY: the write was rolled back, nothing changed. `retryAfterSeconds` is the API's `Retry-After`. */
  | { kind: "busy"; retryAfterSeconds?: number }
  /**
   * A write whose answer was lost (no response, an unreadable success, a 500/502/504): the API may or may not
   * have recorded it. Never worded as "nothing was changed". Reload the record before another write.
   */
  | { kind: "outcomeUnknown" }
  | { kind: "conflict"; code: string | undefined }
  | { kind: "invalid"; fieldErrors: FieldError[] }
  | { kind: "tooManyAttempts" }
  | { kind: "networkError" }
  | { kind: "safetyPause" }
  | { kind: "serverError" };

/** Same as ApiResult, but 401 is left for the caller to name (wrong password, or expired session). */
export type HttpResult<T> =
  Exclude<ApiResult<T>, { kind: "sessionExpired" }> | { kind: "unauthorized" };

export type FetchLike = typeof fetch;

type Query = Record<string, string | number | boolean | undefined>;

export function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.set(key, String(value));
  }
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  return `${baseUrl.replace(/\/+$/, "")}${path}${suffix}`;
}

async function readError(response: Response): Promise<ApiError | undefined> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "code" in body) return body as ApiError;
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Status mapping (access spec R2). 404 means "not found or not yours": unknown, hidden, withdrawn and redacted ids
 * all look the same, so the UI gets one "notFound" result and never guesses which. 403 means the case is visible
 * but the role or the grant does not allow the action. 409 `ACTOR_MISMATCH` means another tab signed in as
 * someone else.
 */
export async function toResult<T>(
  response: Response,
  options: { write?: boolean } = {},
): Promise<HttpResult<T>> {
  const status = response.status;
  if (status >= 200 && status < 300) {
    if (status === 204) return { kind: "ok", data: undefined as T };
    try {
      return { kind: "ok", data: (await response.json()) as T };
    } catch {
      // The write was accepted; only the answer is unreadable. A read has nothing to report.
      return options.write ? { kind: "outcomeUnknown" } : { kind: "serverError" };
    }
  }
  if (status === 401) return { kind: "unauthorized" };
  if (status === 403) return { kind: "notAllowed" };
  if (status === 404) return { kind: "notFound" };
  // Any 503 is the safety pause; the app does not read the body code.
  if (status === 503) return { kind: "safetyPause" };
  if (status === 429) return { kind: "tooManyAttempts" };
  if (status === 409) {
    const error = await readError(response);
    if (error?.code === "RUN_IN_PROGRESS") return { kind: "tryAgainShortly" };
    if (error?.code === "BUSY") {
      const seconds = retryAfterSeconds(response);
      return seconds === undefined
        ? { kind: "busy" }
        : { kind: "busy", retryAfterSeconds: seconds };
    }
    if (error?.code === ERROR_ACTOR_MISMATCH) return { kind: "signedInElsewhere" };
    return { kind: "conflict", code: error?.code };
  }
  if (status === 422) {
    const error = await readError(response);
    return { kind: "invalid", fieldErrors: error?.field_errors ?? [] };
  }
  // After the API commits it can still fail while answering, so a failed write may have been recorded.
  if (options.write && status >= 500) return { kind: "outcomeUnknown" };
  return { kind: "serverError" };
}

/** `Retry-After` as whole seconds (the API sends a number, never a date). */
function retryAfterSeconds(response: Response): number | undefined {
  const value = Number(response.headers.get("Retry-After"));
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export interface SendOptions {
  method: "GET" | "POST";
  url: string;
  accessToken?: string;
  /** The signed-in user id, sent as `X-Acting-User` with the access token. */
  actingUser?: string;
  body?: unknown;
  /** True for a write: a lost answer is then `outcomeUnknown`, not a plain network or server error. */
  write?: boolean;
}

export async function send<T>(fetchImpl: FetchLike, options: SendOptions): Promise<HttpResult<T>> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.accessToken) headers.Authorization = `Bearer ${options.accessToken}`;
  if (options.accessToken && options.actingUser) headers[ACTING_USER_HEADER] = options.actingUser;
  // A FormData body sets its own multipart boundary; the browser adds the header.
  const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetchImpl(options.url, {
      method: options.method,
      headers,
      body:
        options.body === undefined
          ? undefined
          : isForm
            ? (options.body as FormData)
            : JSON.stringify(options.body),
      cache: "no-store",
    });
  } catch {
    return options.write ? { kind: "outcomeUnknown" } : { kind: "networkError" };
  }
  try {
    return await toResult<T>(response, options.write ? { write: true } : {});
  } catch {
    return options.write ? { kind: "outcomeUnknown" } : { kind: "serverError" };
  }
}
