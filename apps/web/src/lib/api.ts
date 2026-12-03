"use client";

import { TOO_MANY_TRIES } from "@gal/shared";

/** Thrown for any non-2xx answer. `fields` holds per-field messages from a 422. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

let refreshing: Promise<void> | null = null;

/** One refresh at a time, shared by every request that got a 401. */
function refreshSession(): Promise<void> {
  refreshing ??= fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin" })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function toError(response: Response): Promise<ApiError> {
  let body: { message?: unknown; fields?: { field: string; message: string }[] } = {};
  try {
    body = (await response.json()) as typeof body;
  } catch {
    // Not JSON.
  }
  const message =
    typeof body.message === "string"
      ? body.message
      : response.status === 429
        ? TOO_MANY_TRIES
        : response.status >= 500
          ? "Something went wrong on our side. Please try again."
          : "That did not work. Please try again.";
  const fields = Object.fromEntries((body.fields ?? []).map((f) => [f.field, f.message]));
  return new ApiError(response.status, message, fields);
}

export async function api<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, ...rest } = init;
  const request = (): Promise<Response> =>
    fetch(`/api${path}`, {
      credentials: "same-origin",
      ...rest,
      headers: {
        ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...rest.headers,
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });

  let response = await request();
  if (response.status === 401 && !path.startsWith("/auth/")) {
    // Try again even if this tab's refresh lost to another tab: the cookie may be new already.
    await refreshSession();
    response = await request();
  }
  if (!response.ok) throw await toError(response);
  if (response.status === 204) return undefined as T;
  const type = response.headers.get("content-type") ?? "";
  if (type.includes("application/json")) return (await response.json()) as T;
  // The API answers "nothing here" (null) with an empty body.
  const text = await response.text();
  return (text === "" ? null : text) as T;
}

export function asApiError(e: unknown): ApiError {
  return e instanceof ApiError
    ? e
    : new ApiError(0, "Could not reach Get A Lawyer. Check your connection and try again.");
}
