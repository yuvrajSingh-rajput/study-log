import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/api-auth";
import { errorResponseBody } from "@/lib/errors";
import { runDailyReport } from "@/lib/report-service";

export const maxDuration = 60;

/**
 * Nightly cron (vercel.json: 0 16 * * * = 21:30 IST). Vercel sends the
 * CRON_SECRET as a bearer token. Returns 500 when delivery failed so the run
 * shows up as failed, and 200 for sent or intentionally skipped runs.
 */
export async function GET(request: NextRequest) {
  const denied = await requireCronAuth(request);
  if (denied) return denied;

  try {
    const outcome = await runDailyReport();
    return NextResponse.json(outcome, { status: outcome.status === "FAILED" ? 500 : 200 });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
