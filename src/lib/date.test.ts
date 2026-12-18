import { describe, expect, it } from "vitest";
import {
  formatIstDate,
  getRecentDayKeys,
  istDayKey,
  istInputToMs,
  msToIstDateInput,
  msToIstTimeInput,
  shiftDayKey,
} from "@/lib/date";

describe("Asia/Kolkata day keys", () => {
  it("keeps the same day just before IST midnight", () => {
    expect(istDayKey(new Date("2026-12-18T18:29:59.999Z"))).toBe("2026-12-18");
  });

  it("rolls over exactly at IST midnight", () => {
    expect(istDayKey(new Date("2026-12-18T18:30:00.000Z"))).toBe("2026-12-19");
  });

  it("formats a readable IST date", () => {
    expect(formatIstDate(new Date("2026-12-18T16:00:00.000Z"))).toContain("18 December");
  });

  it("shifts across month and year boundaries", () => {
    expect(shiftDayKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDayKey("2027-01-01", -1)).toBe("2026-12-31");
    expect(shiftDayKey("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("builds recent day lists oldest first", () => {
    expect(getRecentDayKeys(7, new Date("2026-12-18T16:00:00.000Z"))).toEqual([
      "2026-12-12",
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
    ]);
  });
});

describe("IST form inputs", () => {
  it("converts an IST date and time to UTC milliseconds", () => {
    // 23:30 IST on the 18th is 18:00 UTC.
    expect(istInputToMs("2026-12-18", "23:30")).toBe(Date.parse("2026-12-18T18:00:00.000Z"));
    // 00:15 IST on the 19th is still the 18th in UTC.
    expect(istInputToMs("2026-12-19", "00:15")).toBe(Date.parse("2026-12-18T18:45:00.000Z"));
  });

  it("rejects invalid dates and times", () => {
    expect(istInputToMs("2026-02-30", "10:00")).toBeNull();
    expect(istInputToMs("2026-12-18", "24:00")).toBeNull();
    expect(istInputToMs("2026-12-18", "10:60")).toBeNull();
    expect(istInputToMs("18-12-2026", "10:00")).toBeNull();
    expect(istInputToMs("2026-12-18", "9:00")).toBeNull();
  });

  it("round-trips milliseconds back into IST inputs", () => {
    const ms = Date.parse("2026-12-18T18:45:00.000Z");
    expect(msToIstDateInput(ms)).toBe("2026-12-19");
    expect(msToIstTimeInput(ms)).toBe("00:15");
  });

  it("renders midnight as 00:00, not 24:00", () => {
    expect(msToIstTimeInput(Date.parse("2026-12-18T18:30:00.000Z"))).toBe("00:00");
  });
});
