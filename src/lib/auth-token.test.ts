import { describe, expect, it } from "vitest";
import { createSessionToken, verifySessionToken } from "@/lib/auth-token";

const SECRET = "test-secret-that-is-long-enough-for-hmac";

describe("signed session tokens", () => {
  it("round-trips a fresh token", async () => {
    const token = await createSessionToken(60_000, SECRET);
    await expect(verifySessionToken(token, SECRET)).resolves.toBe(true);
  });

  it("rejects a different secret", async () => {
    const token = await createSessionToken(60_000, SECRET);
    await expect(verifySessionToken(token, `${SECRET}-other`)).resolves.toBe(false);
  });

  it("rejects a tampered payload or signature", async () => {
    const token = await createSessionToken(60_000, SECRET);
    const [payload, signature] = token.split(".");

    await expect(verifySessionToken(`${payload}x.${signature}`, SECRET)).resolves.toBe(false);
    const flipped = `${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
    await expect(verifySessionToken(`${payload}.${flipped}`, SECRET)).resolves.toBe(false);
  });

  it("rejects an expired token", async () => {
    const token = await createSessionToken(60_000, SECRET);
    const future = Date.now() + 61_000;
    await expect(verifySessionToken(token, SECRET, future)).resolves.toBe(false);
  });

  it("rejects missing, malformed, and oversized tokens", async () => {
    await expect(verifySessionToken(undefined, SECRET)).resolves.toBe(false);
    await expect(verifySessionToken("", SECRET)).resolves.toBe(false);
    await expect(verifySessionToken("not-a-token", SECRET)).resolves.toBe(false);
    await expect(verifySessionToken("a.b.c", SECRET)).resolves.toBe(false);
    await expect(verifySessionToken("a".repeat(3000), SECRET)).resolves.toBe(false);
    await expect(verifySessionToken(await createSessionToken(60_000, SECRET), undefined)).resolves.toBe(
      false,
    );
  });
});
