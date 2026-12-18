import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { errorResponseBody } from "@/lib/errors";
import { reorderSubjects } from "@/lib/subject-service";

export async function POST(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const body: unknown = await request.json().catch(() => null);
    const subjects = await reorderSubjects(body);
    return NextResponse.json({ subjects });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
