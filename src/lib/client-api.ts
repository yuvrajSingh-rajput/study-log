import type { ApiErrorPayload } from "@/lib/timer-types";

export class ApiClientError extends Error {
  status: number;
  code?: string;
  payload: ApiErrorPayload | null;

  constructor(status: number, message: string, payload: ApiErrorPayload | null = null) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = payload?.code;
    this.payload = payload;
  }
}

export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;

  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      headers: {
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(0, "Could not reach the desk. Check your connection and try again.");
  }

  const payload = (await response.json().catch(() => null)) as
    | (ApiErrorPayload & Record<string, unknown>)
    | null;

  if (response.status === 401) {
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      window.location.replace("/login");
    }
    throw new ApiClientError(401, payload?.error ?? "Please sign in again.", payload);
  }

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      payload?.error ?? "Something went wrong on the desk. Try again.",
      payload,
    );
  }

  return payload as T;
}
