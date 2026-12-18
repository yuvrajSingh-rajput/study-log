import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { errorResponseBody } from "@/lib/errors";
import { deleteSession, updateManualSession } from "@/lib/session-service";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    const session = await updateManualSession(id, body);
    return NextResponse.json({ session });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const { id } = await context.params;
    await deleteSession(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
