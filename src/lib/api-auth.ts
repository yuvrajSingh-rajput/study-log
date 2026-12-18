import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/auth-token";
import { SESSION_COOKIE } from "@/lib/constants";

/**
 * Every API route except `/api/auth/login` and the cron route calls this
 * first. Proxy protects pages; this protects the data itself.
 */
export async function requireApiAuth(request: NextRequest): Promise<NextResponse | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const valid = await verifySessionToken(token, process.env.AUTH_SECRET);

  if (!valid) {
    return NextResponse.json(
      { error: "Please sign in again.", code: "unauthorized" },
      { status: 401 },
    );
  }

  return null;
}

/**
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Compared in
 * constant time over fixed-length digests so neither length nor content leaks
 * through timing.
 */
export async function requireCronAuth(request: NextRequest): Promise<NextResponse | null> {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "Cron is not configured. Set CRON_SECRET.", code: "cron_unconfigured" },
      { status: 503 },
    );
  }

  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const actualDigest = createHash("sha256").update(header).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();

  if (!timingSafeEqual(actualDigest, expectedDigest)) {
    return NextResponse.json(
      { error: "Unauthorized.", code: "unauthorized" },
      { status: 401 },
    );
  }

  return null;
}
