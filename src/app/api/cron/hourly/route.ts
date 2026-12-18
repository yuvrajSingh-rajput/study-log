import { NextResponse, type NextRequest } from "next/server";
import { requireCronAuth } from "@/lib/api-auth";
import { errorResponseBody } from "@/lib/errors";
import { runHourlyCheckIn } from "@/lib/report-service";

export const maxDuration = 60;

/**
 * Hourly waking-hours check-in (vercel.json schedules: 0 8-22 * * * IST).
 * Returns 200 on sent or skipped (sleeping hours / nothing logged today), 500 on failure.
 */
export async function GET(request: NextRequest) {
  const denied = await requireCronAuth(request);
  if (denied) return denied;

  try {
    const outcome = await runHourlyCheckIn();
    return NextResponse.json(outcome, { status: outcome.status === "FAILED" ? 500 : 200 });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
