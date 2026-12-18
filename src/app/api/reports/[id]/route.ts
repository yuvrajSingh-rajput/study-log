import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { ApiError, errorResponseBody } from "@/lib/errors";
import { getReportByDate } from "@/lib/report-service";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const { id: date } = await context.params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new ApiError(400, "Enter a valid report date (YYYY-MM-DD).", "invalid_date");
    }

    const report = await getReportByDate(date);
    if (!report) {
      throw new ApiError(404, "No report was saved for that date.", "report_not_found");
    }

    return NextResponse.json({ report });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
