import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/api-auth";
import {
  DEFAULT_GOAL_MINUTES,
  MAX_GOAL_MINUTES,
  MAX_GOALS_INTERESTS_LENGTH,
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

function serializeSettings(settings: {
  dailyGoalMinutes: number;
  goalsAndInterests: string | null;
}) {
  return {
    dailyGoalMinutes: settings.dailyGoalMinutes,
    goalsAndInterests: settings.goalsAndInterests ?? "",
  };
}

export async function GET(request: NextRequest) {
  const denied = await requireApiAuth(request);
  if (denied) return denied;

  try {
    const settings = await getSettings();
    return NextResponse.json(serializeSettings(settings));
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
      goalsAndInterests?: unknown;
    } | null;

    if (!body || (body.dailyGoalMinutes === undefined && body.goalsAndInterests === undefined)) {
      throw new ApiError(400, "Send a setting to update.", "invalid_settings");
    }

    const updateData: { dailyGoalMinutes?: number; goalsAndInterests?: string | null } = {};

    if (body.dailyGoalMinutes !== undefined) {
      const minutes = body.dailyGoalMinutes;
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
      updateData.dailyGoalMinutes = minutes;
    }

    if (body.goalsAndInterests !== undefined) {
      if (body.goalsAndInterests !== null && typeof body.goalsAndInterests !== "string") {
        throw new ApiError(
          400,
          "Goals and interests must be text.",
          "invalid_goals_interests",
        );
      }
      const trimmed = (body.goalsAndInterests ?? "").trim();
      if (trimmed.length > MAX_GOALS_INTERESTS_LENGTH) {
        throw new ApiError(
          400,
          `Keep goals and interests to ${MAX_GOALS_INTERESTS_LENGTH} characters or fewer.`,
          "invalid_goals_interests",
        );
      }
      updateData.goalsAndInterests = trimmed || null;
    }

    const settings = await prisma.settings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        dailyGoalMinutes: updateData.dailyGoalMinutes ?? DEFAULT_GOAL_MINUTES,
        goalsAndInterests: updateData.goalsAndInterests ?? null,
      },
      update: updateData,
    });
    return NextResponse.json(serializeSettings(settings));
  } catch (error) {
    const { status, body } = errorResponseBody(error);
    return NextResponse.json(body, { status });
  }
}
