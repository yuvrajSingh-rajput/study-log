import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { exportAllData } from "@/lib/backup-service";
import { errorResponseBody } from "@/lib/errors";
import { istDayKeyFromMs } from "@/lib/stats";

export async function GET(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const payload = await exportAllData();
    const dateKey = istDayKeyFromMs(Date.now());
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="study-log-backup-${dateKey}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
