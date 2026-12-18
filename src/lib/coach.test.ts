import { describe, expect, it, vi } from "vitest";
import {
  AiCoachAdviceSchema,
  buildCoachPromptPayload,
  COACH_SYSTEM_PROMPT,
  computeStudyFocusMetrics,
  generateCoachAdvice,
  readCoachConfig,
  type GeminiModelClient,
} from "@/lib/coach";
import type { StatSession } from "@/lib/stats";

const MIN = 60_000;
const IST_OFFSET = 330 * MIN;

function ist(dayKey: string, time = "21:30"): number {
  const [year, month, day] = dayKey.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return Date.UTC(year, month - 1, day, hour, minute) - IST_OFFSET;
}

const VALID_ADVICE = {
  headline: "1h 20m short of target — trim late chess by 45m tomorrow.",
  gap_analysis:
    "You studied 3h 40m against a 5h goal, leaving an 80m gap while logging 90m of leisure.",
  wasted_time_view:
    "Thirty minutes of chess is fair rest; the extra 60m replaced a late-afternoon study block. This advice only sees what you tracked in Study Log.",
  do_instead: [
    { action: "Start with DSA at 09:00 IST", why: "Morning is your highest-output window.", minutes: 45 },
    { action: "Cap chess after lunch at 30m", why: "Keeps rest refreshing without spilling into evening.", minutes: 30 },
  ],
  tomorrow_plan: [
    { block: "09:00–09:45 IST", subject: "DSA", minutes: 45 },
    { block: "10:00–10:40 IST", subject: "Economics", minutes: 40 },
  ],
};

describe("readCoachConfig", () => {
  it("reads GEMINI_API_KEY and GEMINI_MODEL strictly from env", () => {
    expect(readCoachConfig({})).toEqual({ ok: false, reason: "not_configured" });
    expect(readCoachConfig({ GEMINI_API_KEY: "key" })).toEqual({ ok: false, reason: "not_configured" });
    expect(readCoachConfig({ GEMINI_MODEL: "gemini-3.1-flash-lite" })).toEqual({
      ok: false,
      reason: "not_configured",
    });
    expect(
      readCoachConfig({
        GEMINI_API_KEY: " key_123 ",
        GEMINI_MODEL: " gemini-3.1-flash-lite ",
      }),
    ).toEqual({
      ok: true,
      apiKey: "key_123",
      model: "gemini-3.1-flash-lite",
    });
  });
});

describe("COACH_SYSTEM_PROMPT & AiCoachAdviceSchema", () => {
  it("enforces structured bounds and key coaching rules", () => {
    expect(COACH_SYSTEM_PROMPT).toContain("limited daily energy");
    expect(COACH_SYSTEM_PROMPT).toContain("only sees what was tracked");
    expect(AiCoachAdviceSchema.parse(VALID_ADVICE)).toEqual(VALID_ADVICE);

    expect(() =>
      AiCoachAdviceSchema.parse({
        ...VALID_ADVICE,
        do_instead: [
          ...VALID_ADVICE.do_instead,
          { action: "Three", why: "c", minutes: 20 },
          { action: "Four", why: "d", minutes: 20 },
        ],
      }),
    ).toThrow();
  });
});

describe("computeStudyFocusMetrics & buildCoachPromptPayload", () => {
  it("computes longest focused STUDY stretch and best time window without LEISURE/NEUTRAL noise", () => {
    const sessions: StatSession[] = [
      {
        id: "secret-session-uuid",
        subjectId: "subj-dsa-uuid",
        kind: "STUDY",
        needsReview: false,
        segments: [
          { startedAt: ist("2026-12-18", "08:00"), endedAt: ist("2026-12-18", "09:15") },
        ],
      },
      {
        id: "secret-chess-uuid",
        subjectId: "subj-chess-uuid",
        kind: "LEISURE",
        needsReview: false,
        segments: [
          { startedAt: ist("2026-12-18", "15:00"), endedAt: ist("2026-12-18", "18:00") },
        ],
      },
    ];

    const focus = computeStudyFocusMetrics({
      reportDate: "2026-12-18",
      nowMs: ist("2026-12-18", "21:30"),
      sessions,
    });

    expect(focus).toEqual({
      longestFocusedStretchMinutes: 75,
      bestTimeOfDay: "Morning (06:00–12:00 IST)",
    });

    const payload = buildCoachPromptPayload({
      reportDate: "2026-12-18",
      studyMinutes: 75,
      leisureMinutes: 180,
      neutralMinutes: 0,
      goalMinutes: 300,
      goalMet: false,
      streak: 0,
      sevenDayStudyAvgMinutes: 90,
      sevenDayLeisureAvgMinutes: 60,
      longestFocusedStretchMinutes: focus.longestFocusedStretchMinutes,
      bestTimeOfDay: focus.bestTimeOfDay,
      subjectBreakdown: [
        { subjectId: "subj-dsa-uuid", name: "DSA", color: "#F5C451", kind: "STUDY", ms: 75 * MIN, archived: false },
        { subjectId: "subj-chess-uuid", name: "Chess", color: "#A9B8D4", kind: "LEISURE", ms: 180 * MIN, archived: false },
      ],
      goalsAndInterests: "Preparing for GATE; enjoy chess puzzles",
    });

    expect(payload.goalShortfallMinutes).toBe(225);
    expect(payload.leisureSharePercent).toBe(71);
    expect(payload.subjects).toEqual([
      { name: "DSA", kind: "STUDY", minutes: 75 },
      { name: "Chess", kind: "LEISURE", minutes: 180 },
    ]);

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("secret-session-uuid");
    expect(serialized).not.toContain("subj-dsa-uuid");
    expect(serialized).not.toContain("@");
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("T08:00");
    expect(serialized).not.toContain(String(ist("2026-12-18", "08:00")));
  });
});

describe("generateCoachAdvice", () => {
  const samplePayload = buildCoachPromptPayload({
    reportDate: "2026-12-18",
    studyMinutes: 200,
    leisureMinutes: 60,
    neutralMinutes: 15,
    goalMinutes: 300,
    goalMet: false,
    streak: 1,
    sevenDayStudyAvgMinutes: 240,
    sevenDayLeisureAvgMinutes: 40,
    longestFocusedStretchMinutes: 50,
    bestTimeOfDay: "Morning (06:00–12:00 IST)",
    subjectBreakdown: [
      { subjectId: "s1", name: "Economics", color: "#F5C451", kind: "STUDY", ms: 200 * MIN, archived: false },
      { subjectId: "s2", name: "Chess", color: "#A9B8D4", kind: "LEISURE", ms: 60 * MIN, archived: false },
    ],
    goalsAndInterests: "University finals + coding projects",
  });

  it("returns FALLBACK immediately when Gemini env vars are absent", async () => {
    const result = await generateCoachAdvice(samplePayload, { env: {} });
    expect(result).toEqual({
      aiStatus: "FALLBACK",
      aiAdvice: null,
      aiModel: null,
    });
  });

  it("returns SUCCESS when the mocked Gemini client returns valid structured JSON", async () => {
    const generateContent = vi.fn(async () => ({
      text: JSON.stringify(VALID_ADVICE),
    }));
    const client: GeminiModelClient = { generateContent };

    const result = await generateCoachAdvice(samplePayload, {
      env: { GEMINI_API_KEY: "test-key", GEMINI_MODEL: "gemini-3.1-flash-lite" },
      client,
    });

    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      aiStatus: "SUCCESS",
      aiAdvice: VALID_ADVICE,
      aiModel: "gemini-3.1-flash-lite",
    });
  });

  it("retries once on malformed output or timeout and falls back cleanly on second failure", async () => {
    const generateContent = vi
      .fn<GeminiModelClient["generateContent"]>()
      .mockResolvedValueOnce({ text: "{not json" })
      .mockRejectedValueOnce(new Error("timeout"));

    const result = await generateCoachAdvice(samplePayload, {
      env: { GEMINI_API_KEY: "test-key", GEMINI_MODEL: "gemini-3.1-flash-lite" },
      client: { generateContent },
      timeoutMs: 100,
    });

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      aiStatus: "FALLBACK",
      aiAdvice: null,
      aiModel: "gemini-3.1-flash-lite",
    });
  });

  it("succeeds on the second try if the first call fails once", async () => {
    const generateContent = vi
      .fn<GeminiModelClient["generateContent"]>()
      .mockRejectedValueOnce(new Error("transient 503"))
      .mockResolvedValueOnce({ text: JSON.stringify(VALID_ADVICE) });

    const result = await generateCoachAdvice(samplePayload, {
      env: { GEMINI_API_KEY: "test-key", GEMINI_MODEL: "gemini-3.1-flash-lite" },
      client: { generateContent },
    });

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(result.aiStatus).toBe("SUCCESS");
    expect(result.aiAdvice).toEqual(VALID_ADVICE);
  });
});
