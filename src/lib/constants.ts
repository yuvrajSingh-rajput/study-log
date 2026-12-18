export const TIME_ZONE = "Asia/Kolkata";
export const TIME_ZONE_LABEL = "IST";
export const IST_OFFSET_MS = 330 * 60 * 1000;
export const DEFAULT_GOAL_MINUTES = 300;
export const MIN_GOAL_MINUTES = 30;
export const MAX_GOAL_MINUTES = 16 * 60;
export const FORGOTTEN_SESSION_MS = 3 * 60 * 60 * 1000;
export const FORGOTTEN_SESSION_MINUTES = 180;
export const SNOOZE_MS = 30 * 60 * 1000;
export const REPORT_HOUR_IST = 21;
export const REPORT_MINUTE_IST = 30;
export const HOURLY_START_HOUR_IST = 8;
export const HOURLY_END_HOUR_IST = 22;
/** A report left in SENDING longer than this may be claimed for another attempt. */
export const REPORT_STALE_MS = 10 * 60 * 1000;
/**
 * A late cron run before this hour IST belongs to the previous day, so a run
 * delayed past midnight still reports on the evening it was meant for.
 */
export const REPORT_CATCHUP_HOUR_IST = 6;
/** Upper bound on rows returned to the reports page (about 13 months). */
export const REPORT_LIST_LIMIT = 400;
export const DEFAULT_RESEND_BASE_URL = "https://api.resend.com";
export const DEFAULT_RESEND_FROM = "Study Log <onboarding@resend.dev>";

export const SESSION_COOKIE = "studylog_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES = 8;

export const MAX_SUBJECT_NAME = 40;
export const MAX_NOTE_LENGTH = 280;
export const MAX_GOALS_INTERESTS_LENGTH = 500;

export const SUBJECT_KINDS = ["STUDY", "LEISURE", "NEUTRAL"] as const;
export type SubjectKindValue = (typeof SUBJECT_KINDS)[number];

export function isSubjectKind(value: unknown): value is SubjectKindValue {
  return typeof value === "string" && SUBJECT_KINDS.includes(value as SubjectKindValue);
}

/** Quieter muted colour used for LEISURE totals/bars on dashboard and reports. */
export const LEISURE_DISPLAY_COLOR = "#7E8AA2";
export const NEUTRAL_DISPLAY_COLOR = "#5E6A80";

/** Fixed, theme-safe subject colours. Keep in sync with the settings palette. */
export const SUBJECT_COLORS = [
  { value: "#F5C451", name: "Lamp" },
  { value: "#A9B8D4", name: "Mist" },
  { value: "#B9A9C9", name: "Lilac" },
  { value: "#9CB8A8", name: "Sage" },
  { value: "#E89A7A", name: "Clay" },
  { value: "#7FB3C8", name: "Tide" },
  { value: "#D98FA6", name: "Rose" },
  { value: "#C7B27A", name: "Sand" },
] as const;

export const SUBJECT_COLOR_VALUES = SUBJECT_COLORS.map((color) => color.value);

export function isSubjectColor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    SUBJECT_COLOR_VALUES.includes(value.toUpperCase() as (typeof SUBJECT_COLOR_VALUES)[number])
  );
}
