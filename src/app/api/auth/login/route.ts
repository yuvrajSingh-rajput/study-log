import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSessionToken } from "@/lib/auth-token";
import {
  LOGIN_MAX_FAILURES,
  LOGIN_WINDOW_MS,
  SESSION_COOKIE,
  SESSION_TTL_MS,
} from "@/lib/constants";
import { prisma } from "@/lib/db";

function hashPassword(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}

export async function POST(request: NextRequest) {
  const secret = process.env.AUTH_SECRET;
  const expectedPassword = process.env.AUTH_PASSWORD;

  if (!secret || !expectedPassword) {
    return NextResponse.json(
      {
        error: "Login is not configured. Set AUTH_PASSWORD and AUTH_SECRET in the environment.",
        code: "auth_not_configured",
      },
      { status: 500 },
    );
  }

  const body = (await request.json().catch(() => null)) as { password?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password : "";
  const now = new Date();

  // Login attempts live in Postgres so rate limiting works across serverless instances.
  const ipHash = createHmac("sha256", secret).update(clientIp(request)).digest("hex");
  const windowStart = new Date(now.getTime() - LOGIN_WINDOW_MS);
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  await prisma.loginAttempt.deleteMany({ where: { attemptedAt: { lt: dayAgo } } });

  const recentFailures = await prisma.loginAttempt.findMany({
    where: { ipHash, success: false, attemptedAt: { gte: windowStart } },
    orderBy: { attemptedAt: "asc" },
    select: { attemptedAt: true },
  });

  if (recentFailures.length >= LOGIN_MAX_FAILURES) {
    const oldest = recentFailures[0]?.attemptedAt.getTime() ?? now.getTime();
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + LOGIN_WINDOW_MS - now.getTime()) / 1000),
    );
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));

    return NextResponse.json(
      {
        error: `Too many tries. Wait ${minutes} minute${minutes === 1 ? "" : "s"} before trying again.`,
        code: "rate_limited",
        retryAfterSeconds,
      },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
    );
  }

  const matches = timingSafeEqual(hashPassword(password), hashPassword(expectedPassword));

  await prisma.loginAttempt.create({ data: { ipHash, success: matches } });

  if (!matches) {
    return NextResponse.json(
      { error: "That password doesn't match.", code: "invalid_password" },
      { status: 401 },
    );
  }

  const token = await createSessionToken(SESSION_TTL_MS, secret);
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return response;
}
