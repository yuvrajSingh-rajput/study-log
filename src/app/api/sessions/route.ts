import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { errorResponseBody } from "@/lib/errors";
import { createManualSession, listSessions } from "@/lib/session-service";

export async function GET(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? "250");
    const limit = Number.isFinite(limitParam) ? limitParam : 250;
    return NextResponse.json(await listSessions(limit));
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const body: unknown = await request.json().catch(() => null);
    const session = await createManualSession(body);
    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
