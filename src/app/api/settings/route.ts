import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import {
  DEFAULT_GOAL_MINUTES,
  MAX_GOAL_MINUTES,
  MIN_GOAL_MINUTES,
} from "@/lib/constants";
import { prisma } from "@/lib/db";
import { ApiError, errorResponseBody } from "@/lib/errors";

async function getSettings() {
  return prisma.settings.upsert({
    where: { id: 1 },
    create: { id: 1, dailyGoalMinutes: DEFAULT_GOAL_MINUTES },
    update: {},
  });
}

export async function GET(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const settings = await getSettings();
    return NextResponse.json({ dailyGoalMinutes: settings.dailyGoalMinutes });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}

export async function PATCH(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const body = (await request.json().catch(() => null)) as {
      dailyGoalMinutes?: unknown;
    } | null;
    const minutes = body?.dailyGoalMinutes;

    if (
      typeof minutes !== "number" ||
      !Number.isInteger(minutes) ||
      minutes < MIN_GOAL_MINUTES ||
      minutes > MAX_GOAL_MINUTES
    ) {
      throw new ApiError(
        400,
        `Choose a goal between ${MIN_GOAL_MINUTES / 60} and ${MAX_GOAL_MINUTES / 60} hours.`,
        "invalid_goal",
      );
    }

    const settings = await prisma.settings.upsert({
      where: { id: 1 },
      create: { id: 1, dailyGoalMinutes: minutes },
      update: { dailyGoalMinutes: minutes },
    });
    return NextResponse.json({ dailyGoalMinutes: settings.dailyGoalMinutes });
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
