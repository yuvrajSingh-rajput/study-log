import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { importBackupData } from "@/lib/backup-service";
import { errorResponseBody } from "@/lib/errors";

export async function POST(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const body = await request.json().catch(() => null);
    return NextResponse.json(await importBackupData(body));
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
