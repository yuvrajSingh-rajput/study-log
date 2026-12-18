import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { errorResponseBody } from "@/lib/errors";
import { updateSubject } from "@/lib/subject-service";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const subject = await updateSubject(id, body);
    return NextResponse.json({ subject });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
