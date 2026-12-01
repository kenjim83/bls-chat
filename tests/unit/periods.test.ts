import { describe, expect, it } from "vitest";
import { boundKey, formatPeriod, parsePeriod, periodKey, periodsFor } from "@/server/bls/periods";

describe("periods", () => {
  it("parses BLS period codes", () => {
    expect(parsePeriod("M04")).toEqual({ frequency: "monthly", index: 4 });
    expect(parsePeriod("M13")).toEqual({ frequency: "annual" });
    expect(parsePeriod("A01")).toEqual({ frequency: "annual" });
    expect(parsePeriod("Q02")).toEqual({ frequency: "quarterly", index: 2 });
    expect(parsePeriod("M14")).toBeNull();
    expect(parsePeriod("X01")).toBeNull();
  });

  it("formats periods", () => {
    expect(formatPeriod(2020, "M04")).toBe("2020-04");
    expect(formatPeriod(2020, "Q02")).toBe("2020-Q2");
    expect(formatPeriod(2020, "M13")).toBe("2020");
    expect(formatPeriod(2020, "A01")).toBe("2020");
  });

  it("orders periods within a year", () => {
    expect(periodKey(2020, "M03")).toBe(periodKey(2020, "Q01"));
    expect(periodKey(2020, "M12")).toBeLessThan(periodKey(2020, "M13"));
    expect(periodKey(2019, "A01")).toBeLessThan(periodKey(2020, "M01"));
  });

  it("parses range bounds", () => {
    expect(boundKey("2020", "start")).toBe(202000);
    expect(boundKey("2020", "end")).toBe(202013);
    expect(boundKey("2020-04", "start")).toBe(202004);
    expect(boundKey("2020-Q2", "start")).toBe(202004);
    expect(boundKey("2020Q2", "end")).toBe(202006);
    expect(() => boundKey("April 2020", "start")).toThrow(/Invalid date/);
    expect(() => boundKey("2020-13", "start")).toThrow(/Invalid month/);
  });

  it("lists period codes per frequency", () => {
    expect(periodsFor("monthly")).toHaveLength(12);
    expect(periodsFor("annual")).toEqual(["M13", "A01"]);
  });
});
