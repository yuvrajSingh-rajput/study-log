import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import { ApiError, errorResponseBody } from "@/lib/errors";
import {
  pauseTimer,
  resumeTimer,
  reviewTimerSession,
  snoozeTimer,
  startTimer,
  stopTimer,
} from "@/lib/timer-service";
import type { TimerActionResponse } from "@/lib/timer-types";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ action: string }> },
) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const { action } = await context.params;
    const body: unknown = await request.json().catch(() => null);
    let result: TimerActionResponse;

    switch (action) {
      case "start":
        result = await startTimer(body);
        break;
      case "pause":
        result = await pauseTimer();
        break;
      case "resume":
        result = await resumeTimer();
        break;
      case "stop":
        result = await stopTimer();
        break;
      case "snooze":
        result = await snoozeTimer();
        break;
      case "review":
        result = await reviewTimerSession(body);
        break;
      default:
        throw new ApiError(404, "Unknown timer action.", "unknown_action");
    }

    return NextResponse.json(result);
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
