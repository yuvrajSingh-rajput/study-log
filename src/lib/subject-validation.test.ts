import { describe, expect, it } from "vitest";
import { normalizeSubjectColor, normalizeSubjectName } from "@/lib/subject-validation";

describe("normalizeSubjectName", () => {
  it("trims and collapses whitespace", () => {
    expect(normalizeSubjectName("  Organic   Chemistry \t ")).toEqual({
      name: "Organic Chemistry",
    });
  });

  it("rejects empty and whitespace-only names", () => {
    expect(normalizeSubjectName("").error).toBeTruthy();
    expect(normalizeSubjectName("   \t\n ").error).toBeTruthy();
    expect(normalizeSubjectName(null).error).toBeTruthy();
    expect(normalizeSubjectName(42).error).toBeTruthy();
  });

  it("rejects names over 40 characters after trimming", () => {
    const forty = "a".repeat(40);
    expect(normalizeSubjectName(`  ${forty}  `)).toEqual({ name: forty });
    expect(normalizeSubjectName("a".repeat(41)).error).toBeTruthy();
  });

  it("rejects non-whitespace control characters", () => {
    expect(normalizeSubjectName("Physics\u0000").error).toBeTruthy();
    expect(normalizeSubjectName("Physics\u0007").error).toBeTruthy();
    expect(normalizeSubjectName("Physics\u007f").error).toBeTruthy();
  });

  it("collapses newlines and tabs into spaces", () => {
    expect(normalizeSubjectName("Line\nbreak\there")).toEqual({ name: "Line break here" });
  });
});

describe("normalizeSubjectColor", () => {
  it("accepts palette colours case-insensitively and upper-cases them", () => {
    expect(normalizeSubjectColor("#f5c451")).toBe("#F5C451");
    expect(normalizeSubjectColor("#A9B8D4")).toBe("#A9B8D4");
  });

  it("uses the fallback only when the field is omitted", () => {
    expect(normalizeSubjectColor(undefined, "#F5C451")).toBe("#F5C451");
    expect(normalizeSubjectColor(undefined)).toBeNull();
    expect(normalizeSubjectColor("", "#F5C451")).toBeNull();
  });

  it("rejects colours outside the palette", () => {
    expect(normalizeSubjectColor("#000000")).toBeNull();
    expect(normalizeSubjectColor("red")).toBeNull();
    expect(normalizeSubjectColor("#F5C451; background:url(x)")).toBeNull();
    expect(normalizeSubjectColor(123)).toBeNull();
  });
});
