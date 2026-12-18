import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { ApiError, errorResponseBody } from "@/lib/errors";
import { renderReportPdfBuffer, type PdfTheme } from "@/lib/report-pdf";
import { getReportByDate } from "@/lib/report-service";

export const maxDuration = 30;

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

    const themeParam = request.nextUrl.searchParams.get("theme");
    const theme: PdfTheme = themeParam === "print" ? "print" : "dark";
    const inline = request.nextUrl.searchParams.get("inline") === "1";

    const buffer = await renderReportPdfBuffer(report, theme);
    const filename = `study-log-report-${date}${theme === "print" ? "-print" : ""}.pdf`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
