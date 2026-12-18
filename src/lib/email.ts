import { DEFAULT_RESEND_BASE_URL, DEFAULT_RESEND_FROM } from "@/lib/constants";

export type EmailEnv = Record<string, string | undefined>;

export type EmailConfig = {
  apiKey: string;
  from: string;
  to: string;
  /** Resend API origin; overridable for tests. */
  baseUrl: string;
  /** Public app origin for the "Open Study Log" link, when known. */
  appUrl: string | null;
};

export type EmailConfigResult =
  | { ok: true; config: EmailConfig }
  | { ok: false; error: string; to: string | null };

export class EmailSendError extends Error {
  status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "EmailSendError";
    this.status = status;
  }
}

function normalizeOrigin(value: string | undefined, fallbackScheme = "https://"): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `${fallbackScheme}${trimmed}`;
  try {
    const url = new URL(withScheme);
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** APP_URL, else Vercel's production/deployment URL, else null. */
export function resolveAppUrl(env: EmailEnv = process.env): string | null {
  const explicit = normalizeOrigin(env.APP_URL);
  if (explicit) return explicit;

  const vercel =
    normalizeOrigin(env.VERCEL_PROJECT_PRODUCTION_URL) ??
    normalizeOrigin(env.VERCEL_URL);
  if (vercel) return vercel.replace(/^http:\/\//i, "https://");

  return null;
}

/**
 * Email delivery is optional at boot: the app runs without it and reports are
 * marked FAILED with a clear reason until a key and recipient are present.
 */
export function readEmailConfig(env: EmailEnv = process.env): EmailConfigResult {
  const apiKey = env.RESEND_API_KEY?.trim() ?? "";
  const to = env.REPORT_TO_EMAIL?.trim() ?? "";

  if (!apiKey) {
    return {
      ok: false,
      error: "Email is not set up: add RESEND_API_KEY to the environment, then resend this report.",
      to: to || null,
    };
  }

  if (!to) {
    return {
      ok: false,
      error: "Email is not set up: add REPORT_TO_EMAIL to the environment, then resend this report.",
      to: null,
    };
  }

  return {
    ok: true,
    config: {
      apiKey,
      from: env.RESEND_FROM_EMAIL?.trim() || DEFAULT_RESEND_FROM,
      to,
      baseUrl: (normalizeOrigin(env.RESEND_BASE_URL) ?? DEFAULT_RESEND_BASE_URL).replace(
        /\/+$/,
        "",
      ),
      appUrl: resolveAppUrl(env),
    },
  };
}

export function isEmailConfigured(env: EmailEnv = process.env): boolean {
  return readEmailConfig(env).ok;
}

export type EmailAttachment = {
  filename: string;
  /** Base64-encoded file content or Buffer (automatically base64-encoded). */
  content: string | Buffer;
  contentType?: string;
};

export type SendEmailInput = {
  config: EmailConfig;
  to?: string;
  from?: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
  /** Resend deduplicates retries that carry the same key. */
  idempotencyKey?: string;
  timeoutMs?: number;
};

const EMAIL_TIMEOUT_MS = 15_000;

/**
 * Sends one email through Resend's REST API. No SDK: a single POST with a
 * bearer token, a timeout, and an idempotency key.
 */
export async function sendEmail(input: SendEmailInput): Promise<{ id: string }> {
  const { config } = input;
  const timeoutMs = input.timeoutMs ?? EMAIL_TIMEOUT_MS;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.apiKey}`,
    "Content-Type": "application/json",
  };
  if (input.idempotencyKey) headers["Idempotency-Key"] = input.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/emails`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: input.from ?? config.from,
        to: [input.to ?? config.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.attachments && input.attachments.length > 0
          ? {
              attachments: input.attachments.map((att) => ({
                filename: att.filename,
                content: Buffer.isBuffer(att.content)
                  ? att.content.toString("base64")
                  : att.content,
                ...(att.contentType ? { content_type: att.contentType } : {}),
              })),
            }
          : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      throw new EmailSendError(
        `Resend did not respond within ${Math.round(timeoutMs / 1000)} seconds. Try again in a minute.`,
      );
    }
    throw new EmailSendError("Could not reach Resend. Check the connection and try again.");
  }

  const payload = (await response.json().catch(() => null)) as
    | { id?: unknown; message?: unknown; error?: unknown }
    | null;

  if (!response.ok) {
    const detail =
      typeof payload?.message === "string"
        ? payload.message
        : typeof payload?.error === "string"
          ? payload.error
          : response.statusText || "Request failed";
    throw new EmailSendError(
      `Resend rejected the email (${response.status}): ${detail.slice(0, 300)}`,
      response.status,
    );
  }

  const id = typeof payload?.id === "string" ? payload.id.trim() : "";
  if (!id) {
    throw new EmailSendError("Resend accepted the request but returned no email id.", response.status);
  }

  return { id };
}
