import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { errorResponseBody } from "@/lib/errors";
import { resendReportById } from "@/lib/report-service";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    return NextResponse.json(await resendReportById(id));
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
