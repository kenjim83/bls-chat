import { describe, expect, it } from "vitest";
import { cleanTitle, fallbackTitle } from "@/server/agent/title";
import { specificityOf } from "@/server/bls/import/build";

describe("cleanTitle", () => {
  it("keeps the first line and strips quotes and trailing punctuation", () => {
    expect(cleanTitle('"Teen unemployment trends."\nextra')).toBe("Teen unemployment trends");
    expect(cleanTitle("  **Prime-age participation**  ")).toBe("Prime-age participation");
  });

  it("caps titles at 8 words and 60 characters", () => {
    expect(cleanTitle("one two three four five six seven eight nine ten")).toBe(
      "one two three four five six seven eight",
    );
    expect(cleanTitle("a".repeat(80)).length).toBeLessThanOrEqual(60);
  });

  it("returns empty for empty model output so the caller falls back", () => {
    expect(cleanTitle("")).toBe("");
    expect(fallbackTitle("  What   was the rate?  ")).toBe("What was the rate?");
  });
});

describe("specificityOf", () => {
  it("counts attributes that narrow the population, ignoring labor force status", () => {
    expect(specificityOf({ lfst: "40", ages: "00", sexs: "0", race: "00" })).toBe(0);
    expect(specificityOf({ lfst: "40", ages: "08", sexs: "2", race: "00" })).toBe(2);
    expect(specificityOf({ ages: "", sexs: "1" })).toBe(1);
  });
});
