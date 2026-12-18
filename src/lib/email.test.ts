import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EmailSendError,
  isEmailConfigured,
  readEmailConfig,
  resolveAppUrl,
  sendEmail,
} from "@/lib/email";

const ENV_KEYS = [
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "REPORT_TO_EMAIL",
  "RESEND_BASE_URL",
  "APP_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "VERCEL_URL",
] as const;

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
});

describe("resolveAppUrl", () => {
  it("prefers APP_URL and strips trailing slashes", () => {
    expect(resolveAppUrl({ APP_URL: "http://localhost:3000/" })).toBe("http://localhost:3000");
    expect(
      resolveAppUrl({
        APP_URL: "https://study.example",
        VERCEL_PROJECT_PRODUCTION_URL: "study-log.vercel.app",
      }),
    ).toBe("https://study.example");
  });

  it("adds a scheme when APP_URL is bare and skips invalid values", () => {
    expect(resolveAppUrl({ APP_URL: "study.example" })).toBe("https://study.example");
    expect(resolveAppUrl({ APP_URL: "not a url at all", VERCEL_URL: "preview.vercel.app" })).toBe(
      "https://preview.vercel.app",
    );
  });

  it("falls back to Vercel URLs, production first, always https", () => {
    expect(resolveAppUrl({ VERCEL_PROJECT_PRODUCTION_URL: "study-log.vercel.app" })).toBe(
      "https://study-log.vercel.app",
    );
    expect(
      resolveAppUrl({
        VERCEL_PROJECT_PRODUCTION_URL: "study-log.vercel.app",
        VERCEL_URL: "study-log-git-main.vercel.app",
      }),
    ).toBe("https://study-log.vercel.app");
    expect(resolveAppUrl({ VERCEL_URL: "http://study-log-abc.vercel.app" })).toBe(
      "https://study-log-abc.vercel.app",
    );
    expect(resolveAppUrl({})).toBeNull();
  });
});

describe("readEmailConfig", () => {
  it("reports missing key and recipient separately", () => {
    const noKey = readEmailConfig({ REPORT_TO_EMAIL: "me@example.com" });
    expect(noKey.ok).toBe(false);
    if (!noKey.ok) {
      expect(noKey.error).toContain("RESEND_API_KEY");
      expect(noKey.to).toBe("me@example.com");
    }

    const noTo = readEmailConfig({ RESEND_API_KEY: "re_test" });
    expect(noTo.ok).toBe(false);
    if (!noTo.ok) {
      expect(noTo.error).toContain("REPORT_TO_EMAIL");
    }

    expect(readEmailConfig({})).toMatchObject({ ok: false });
    expect(isEmailConfigured({})).toBe(false);
  });

  it("builds config with defaults and overrides", () => {
    const result = readEmailConfig({
      RESEND_API_KEY: " re_test_key ",
      REPORT_TO_EMAIL: "me@example.com",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.config).toEqual({
        apiKey: "re_test_key",
        from: "Study Log <onboarding@resend.dev>",
        to: "me@example.com",
        baseUrl: "https://api.resend.com",
        appUrl: null,
      });
    }

    const custom = readEmailConfig({
      RESEND_API_KEY: "re_test_key",
      RESEND_FROM_EMAIL: "Study Log <reports@study.example>",
      REPORT_TO_EMAIL: "me@example.com",
      RESEND_BASE_URL: "http://127.0.0.1:4010/",
      APP_URL: "https://study.example/",
    });
    expect(custom.ok).toBe(true);
    if (custom.ok) {
      expect(custom.config.from).toBe("Study Log <reports@study.example>");
      expect(custom.config.baseUrl).toBe("http://127.0.0.1:4010");
      expect(custom.config.appUrl).toBe("https://study.example");
    }
    expect(isEmailConfigured({ RESEND_API_KEY: "re_test", REPORT_TO_EMAIL: "me@example.com" })).toBe(
      true,
    );
  });
});

describe("sendEmail", () => {
  const config = {
    apiKey: "re_test_key",
    from: "Study Log <onboarding@resend.dev>",
    to: "me@example.com",
    baseUrl: "https://api.resend.test",
    appUrl: "https://study.example",
  };

  const baseInput = {
    config,
    subject: "Study Log · Fri 18 Dec — goal met (5h 10m)",
    html: "<p>Hello</p>",
    text: "Hello",
    idempotencyKey: "study-log-report-2026-12-18",
  };

  it("POSTs to Resend with bearer auth and the idempotency key", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ id: "email_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendEmail(baseInput);
    expect(result).toEqual({ id: "email_123" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.test/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Bearer re_test_key",
      "Content-Type": "application/json",
      "Idempotency-Key": "study-log-report-2026-12-18",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init.body))).toEqual({
      from: "Study Log <onboarding@resend.dev>",
      to: ["me@example.com"],
      subject: baseInput.subject,
      html: "<p>Hello</p>",
      text: "Hello",
    });
  });

  it("omits the idempotency header when no key is given and allows overrides", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ id: "email_456" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await sendEmail({
      ...baseInput,
      idempotencyKey: undefined,
      to: "other@example.com",
      from: "Study Log <reports@study.example>",
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).not.toHaveProperty("Idempotency-Key");
    expect(JSON.parse(String(init.body))).toMatchObject({
      from: "Study Log <reports@study.example>",
      to: ["other@example.com"],
    });
  });

  it("turns a Resend error payload into a readable EmailSendError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            statusCode: 403,
            name: "validation_error",
            message:
              "You can only send testing emails to your own email address (me@example.com).",
          }),
          { status: 403, statusText: "Forbidden" },
        );
      }),
    );

    const error = await sendEmail(baseInput).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EmailSendError);
    const sendError = error as EmailSendError;
    expect(sendError.status).toBe(403);
    expect(sendError.message).toBe(
      "Resend rejected the email (403): You can only send testing emails to your own email address (me@example.com).",
    );
  });

  it("falls back to the status text when the error body is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 502, statusText: "Bad Gateway" })),
    );

    await expect(sendEmail(baseInput)).rejects.toThrow(
      "Resend rejected the email (502): Bad Gateway",
    );
  });

  it("reports network failures and timeouts clearly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    await expect(sendEmail(baseInput)).rejects.toThrow(
      "Could not reach Resend. Check the connection and try again.",
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const error = new Error("The operation timed out.");
        error.name = "TimeoutError";
        throw error;
      }),
    );
    await expect(sendEmail(baseInput)).rejects.toThrow(
      "Resend did not respond within 15 seconds. Try again in a minute.",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        throw error;
      }),
    );
    await expect(sendEmail({ ...baseInput, timeoutMs: 5000 })).rejects.toThrow(
      "Resend did not respond within 5 seconds. Try again in a minute.",
    );
  });

  it("sends attachments as base64 in the Resend payload when provided", async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ id: "email_pdf" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await sendEmail({
      ...baseInput,
      attachments: [
        {
          filename: "study-log-report-2026-12-18.pdf",
          content: Buffer.from("%PDF-1.4\n"),
          contentType: "application/pdf",
        },
        {
          filename: "already-encoded.txt",
          content: "aGVsbG8=",
        },
      ],
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).attachments).toEqual([
      {
        filename: "study-log-report-2026-12-18.pdf",
        content: Buffer.from("%PDF-1.4\n").toString("base64"),
        content_type: "application/pdf",
      },
      {
        filename: "already-encoded.txt",
        content: "aGVsbG8=",
      },
    ]);
  });

  it("fails when Resend returns no email id", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );
    await expect(sendEmail(baseInput)).rejects.toThrow(
      "Resend accepted the request but returned no email id.",
    );
  });
});
