import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { IST_OFFSET_MS, type SubjectKindValue } from "@/lib/constants";
import { shiftDayKey } from "@/lib/date";
import type {
  AiCoachAdvice,
  AiCoachStatusValue,
  ReportSubjectLine,
} from "@/lib/report-types";
import {
  billableIntervalsForSession,
  istDayStartMs,
  splitIntervalByIstDay,
  type StatSession,
} from "@/lib/stats";

export const COACH_TIMEOUT_MS = 15_000;

export const AiCoachAdviceSchema = z.object({
  headline: z.string().trim().min(1).max(200),
  gap_analysis: z.string().trim().min(1).max(600),
  wasted_time_view: z.string().trim().min(1).max(600),
  do_instead: z
    .array(
      z.object({
        action: z.string().trim().min(1).max(200),
        why: z.string().trim().min(1).max(300),
        minutes: z.number().int().min(1).max(240),
      }),
    )
    .max(3),
  tomorrow_plan: z
    .array(
      z.object({
        block: z.string().trim().min(1).max(120),
        subject: z.string().trim().min(1).max(80),
        minutes: z.number().int().min(5).max(120),
      }),
    )
    .max(6),
});

export const COACH_SYSTEM_PROMPT = [
  "You are a practical study coach for a student with limited daily energy.",
  "Be honest, grounded, and constructive — never harsh, preachy, or judgmental.",
  "Do not diagnose the student or judge their character.",
  "Use ONLY the pre-computed aggregates provided in the input JSON; do not perform new arithmetic or invent numbers.",
  "Explain how far the student is from their daily study goal and how much of any shortfall leisure time explains.",
  "Treat chess and games as legitimate rest within healthy limits, and state what daily leisure amount is reasonable.",
  "Where leisure took time away from study, suggest practical ways to redirect excess leisure using the student's stated goals and interests (for example, turning chess into focused tactical/problem-solving practice, or games into a small project or timed break).",
  "Suggest realistic changes: study blocks of roughly 25–50 minutes with short breaks, placing the hardest subject at the student's best time of day, and include at most 3 action items in `do_instead`.",
  "Explicitly mention that this advice only sees what was tracked in Study Log.",
].join(" ");

export type CoachAggregateSubject = {
  name: string;
  kind: SubjectKindValue;
  minutes: number;
};

export type CoachPromptPayload = {
  reportDate: string;
  studyMinutes: number;
  leisureMinutes: number;
  neutralMinutes: number;
  goalMinutes: number;
  goalMet: boolean;
  goalShortfallMinutes: number;
  leisureSharePercent: number;
  streakDays: number;
  sevenDayStudyAvgMinutes: number;
  sevenDayLeisureAvgMinutes: number;
  longestFocusedStretchMinutes: number;
  bestTimeOfDay: string;
  subjects: CoachAggregateSubject[];
  goalsAndInterests: string | null;
};

export type CoachConfig =
  | { ok: true; apiKey: string; model: string }
  | { ok: false; reason: "not_configured" };

export function readCoachConfig(
  env: Record<string, string | undefined> = process.env,
): CoachConfig {
  const apiKey = env.GEMINI_API_KEY?.trim() ?? "";
  const model = env.GEMINI_MODEL?.trim() ?? "";
  if (!apiKey || !model) {
    return { ok: false, reason: "not_configured" };
  }
  return { ok: true, apiKey, model };
}

function timeBucketLabel(istHour: number): string {
  if (istHour >= 6 && istHour < 12) return "Morning (06:00–12:00 IST)";
  if (istHour >= 12 && istHour < 17) return "Afternoon (12:00–17:00 IST)";
  if (istHour >= 17 && istHour < 22) return "Evening (17:00–22:00 IST)";
  return "Late night (22:00–06:00 IST)";
}

/**
 * Computes longest single focused STUDY stretch on `reportDate` and the
 * time-of-day window with the highest STUDY minutes over the last 7 days.
 */
export function computeStudyFocusMetrics(args: {
  reportDate: string;
  nowMs: number;
  sessions: StatSession[];
}): { longestFocusedStretchMinutes: number; bestTimeOfDay: string } {
  const { reportDate, nowMs, sessions } = args;
  const weekKeys = new Set<string>();
  for (let offset = 6; offset >= 0; offset -= 1) {
    weekKeys.add(shiftDayKey(reportDate, -offset));
  }

  let longestStretchMs = 0;
  const bucketMs = new Map<string, number>();

  for (const session of sessions) {
    if ((session.kind ?? "STUDY") !== "STUDY") continue;

    const intervals = billableIntervalsForSession(session, nowMs);
    let sessionReportMs = 0;

    for (const interval of intervals) {
      for (const slice of splitIntervalByIstDay(interval.start, interval.end)) {
        if (slice.dayKey === reportDate) {
          sessionReportMs += slice.ms;
        }
        if (weekKeys.has(slice.dayKey)) {
          const sliceStartMs = Math.max(interval.start, istDayStartMs(slice.dayKey));
          const midMs = sliceStartMs + Math.floor(slice.ms / 2);
          const istHour = new Date(midMs + IST_OFFSET_MS).getUTCHours();
          const bucket = timeBucketLabel(istHour);
          bucketMs.set(bucket, (bucketMs.get(bucket) ?? 0) + slice.ms);
        }
      }
    }

    if (sessionReportMs > longestStretchMs) {
      longestStretchMs = sessionReportMs;
    }
  }

  let bestBucket = "No study window recorded yet";
  let bestMs = 0;
  for (const [bucket, ms] of bucketMs) {
    if (ms > bestMs) {
      bestMs = ms;
      bestBucket = bucket;
    }
  }

  return {
    longestFocusedStretchMinutes: Math.floor(longestStretchMs / 60_000),
    bestTimeOfDay: bestBucket,
  };
}

/**
 * Builds the strictly sanitized aggregate payload sent to Gemini.
 * Never includes email, password, IDs, or raw timestamps.
 */
export function buildCoachPromptPayload(args: {
  reportDate: string;
  studyMinutes: number;
  leisureMinutes: number;
  neutralMinutes: number;
  goalMinutes: number;
  goalMet: boolean;
  streak: number;
  sevenDayStudyAvgMinutes: number;
  sevenDayLeisureAvgMinutes: number;
  longestFocusedStretchMinutes: number;
  bestTimeOfDay: string;
  subjectBreakdown: ReportSubjectLine[];
  goalsAndInterests: string | null;
}): CoachPromptPayload {
  const studyAndLeisure = args.studyMinutes + args.leisureMinutes;
  const leisureSharePercent =
    studyAndLeisure > 0
      ? Math.round((args.leisureMinutes / studyAndLeisure) * 100)
      : 0;

  return {
    reportDate: args.reportDate,
    studyMinutes: args.studyMinutes,
    leisureMinutes: args.leisureMinutes,
    neutralMinutes: args.neutralMinutes,
    goalMinutes: args.goalMinutes,
    goalMet: args.goalMet,
    goalShortfallMinutes: Math.max(0, args.goalMinutes - args.studyMinutes),
    leisureSharePercent,
    streakDays: args.streak,
    sevenDayStudyAvgMinutes: args.sevenDayStudyAvgMinutes,
    sevenDayLeisureAvgMinutes: args.sevenDayLeisureAvgMinutes,
    longestFocusedStretchMinutes: args.longestFocusedStretchMinutes,
    bestTimeOfDay: args.bestTimeOfDay,
    subjects: args.subjectBreakdown
      .filter((line) => line.ms > 0)
      .map((line) => ({
        name: line.name,
        kind: line.kind ?? "STUDY",
        minutes: Math.round(line.ms / 60_000),
      })),
    goalsAndInterests: args.goalsAndInterests?.trim() || null,
  };
}

export type GeminiModelClient = {
  generateContent(params: {
    model: string;
    contents: string;
    config: {
      systemInstruction: string;
      responseMimeType: string;
      responseJsonSchema: unknown;
      temperature: number;
      abortSignal: AbortSignal;
    };
  }): Promise<{ text?: string | null }>;
};

export type CoachGenerationResult = {
  aiStatus: AiCoachStatusValue;
  aiAdvice: AiCoachAdvice | null;
  aiModel: string | null;
};

async function callCoachOnce(
  client: GeminiModelClient,
  model: string,
  payload: CoachPromptPayload,
  timeoutMs: number,
): Promise<AiCoachAdvice> {
  const response = await client.generateContent({
    model,
    contents: JSON.stringify(payload),
    config: {
      systemInstruction: COACH_SYSTEM_PROMPT,
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(AiCoachAdviceSchema),
      temperature: 0.3,
      abortSignal: AbortSignal.timeout(timeoutMs),
    },
  });

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsedJson = JSON.parse(rawText) as unknown;
  return AiCoachAdviceSchema.parse(parsedJson);
}

/**
 * Generates structured coach advice via Gemini with a 15-second timeout and
 * one retry. Never throws: returns FALLBACK so email delivery still succeeds.
 */
export async function generateCoachAdvice(
  payload: CoachPromptPayload,
  options: {
    env?: Record<string, string | undefined>;
    client?: GeminiModelClient;
    timeoutMs?: number;
  } = {},
): Promise<CoachGenerationResult> {
  const config = readCoachConfig(options.env);
  if (!config.ok) {
    return { aiStatus: "FALLBACK", aiAdvice: null, aiModel: null };
  }

  const client: GeminiModelClient =
    options.client ?? new GoogleGenAI({ apiKey: config.apiKey }).models;
  const timeoutMs = options.timeoutMs ?? COACH_TIMEOUT_MS;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const advice = await callCoachOnce(client, config.model, payload, timeoutMs);
      return {
        aiStatus: "SUCCESS",
        aiAdvice: advice,
        aiModel: config.model,
      };
    } catch {
      // Retry once, then fall back cleanly.
    }
  }

  return {
    aiStatus: "FALLBACK",
    aiAdvice: null,
    aiModel: config.model,
  };
}
