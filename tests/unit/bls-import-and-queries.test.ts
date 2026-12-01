import type Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  computeStats,
  getImportMeta,
  getObservations,
  getSeriesInfo,
  listDimensions,
  listDimensionValues,
  searchSeries,
  toFtsQuery,
} from "@/server/bls/queries";
import { buildFixtureDb } from "./helpers";

let db: Database.Database;
let summary: Awaited<ReturnType<typeof buildFixtureDb>>["summary"];

beforeAll(async () => {
  ({ db, summary } = await buildFixtureDb());
});
afterAll(() => db?.close());

describe("import", () => {
  it("loads every fixture row", () => {
    expect(summary.series).toBe(7);
    expect(summary.observations).toBe(198);
    expect(summary.dimensions).toBeGreaterThan(15);
  });

  it("records metadata and dimension columns from the ln.series header", () => {
    const meta = getImportMeta(db);
    expect(meta.latest_period).toBe("2021 M12");
    expect(listDimensions(db).map((d) => d.name).sort()).toEqual(
      ["ages", "education", "lfst", "race", "sexs"].sort(),
    );
  });

  it("stores '-' values as NULL and trims padded values", () => {
    const row = db
      .prepare(`SELECT value FROM observation WHERE series_id='LNS14000006' AND year=2021 AND period='M12'`)
      .get() as { value: number | null };
    expect(row.value).toBeNull();
    const apr = db
      .prepare(`SELECT value FROM observation WHERE series_id='LNS14000000' AND year=2020 AND period='M04'`)
      .get() as { value: number };
    expect(apr.value).toBe(14.8);
  });
});

describe("searchSeries", () => {
  it("builds safe FTS queries", () => {
    expect(toFtsQuery('unemployment "rate" OR women*', "AND")).toBe('"unemployment"* AND "rate"* AND "or"* AND "women"*');
    expect(toFtsQuery("the of", "AND")).toBeNull();
  });

  it("ranks the headline series first", () => {
    const r = searchSeries(db, { query: "unemployment rate", seasonal: "S" });
    expect(r[0].series_id).toBe("LNS14000000");
  });

  it("matches dimension text, not just titles", () => {
    const r = searchSeries(db, { query: "unemployment women" });
    expect(r.map((s) => s.series_id)).toContain("LNS14000002");
  });

  it("filters by dimension codes", () => {
    const r = searchSeries(db, { query: "unemployment", filters: { race: "03" } });
    expect(r.map((s) => s.series_id)).toEqual(["LNS14000006"]);
  });

  it("rejects unknown dimensions", () => {
    expect(() => searchSeries(db, { filters: { "x; DROP": "1" } })).toThrow(/Unknown dimension/);
  });

  it("falls back to OR matching", () => {
    const r = searchSeries(db, { query: "participation zebra" });
    expect(r[0].series_id).toBe("LNS11300000");
  });
});

describe("getSeriesInfo / dimensions", () => {
  it("decodes attributes and footnotes", () => {
    const [info] = getSeriesInfo(db, ["LNS14000002"]);
    expect(info.seasonal_adjustment).toBe("Seasonally Adjusted");
    expect(info.frequency).toBe("Monthly");
    expect(info.attributes.find((a) => a.dimension === "sexs")?.text).toBe("Women");
  });

  it("lists dimension values with a text filter", () => {
    expect(listDimensionValues(db, "race", "black")).toEqual([
      { code: "03", text: "Black or African American" },
    ]);
  });
});

describe("getObservations", () => {
  it("returns monthly data in a range", () => {
    const [s] = getObservations(db, { seriesIds: ["LNS14000000"], start: "2020-03", end: "2020-05" });
    expect(s.observations.map((o) => [o.date, o.value])).toEqual([
      ["2020-03", 4.4],
      ["2020-04", 14.8],
      ["2020-05", 13.2],
    ]);
  });

  it("returns annual averages (M13) for NSA monthly series", () => {
    const [s] = getObservations(db, { seriesIds: ["LNU04000000"], frequency: "annual" });
    expect(s.observations.map((o) => o.date)).toEqual(["2019", "2020", "2021"]);
  });

  it("uses native frequency for annual-only and quarterly series", () => {
    const [a, q] = getObservations(db, { seriesIds: ["LNU04027689A", "LNU04000000Q"], start: "2020", end: "2020" });
    expect(a.frequency).toBe("annual");
    expect(a.observations).toHaveLength(1);
    expect(q.observations.map((o) => o.date)).toEqual(["2020-Q1", "2020-Q2", "2020-Q3", "2020-Q4"]);
  });

  it("explains missing data", () => {
    const [s] = getObservations(db, { seriesIds: ["LNS14000000"], frequency: "annual" });
    expect(s.observations).toHaveLength(0);
    expect(s.note).toMatch(/LNU/);
    const [u] = getObservations(db, { seriesIds: ["NOPE"] });
    expect(u.note).toMatch(/Unknown series/);
  });

  it("truncates to the most recent points", () => {
    const [s] = getObservations(db, { seriesIds: ["LNS14000000"], maxPoints: 3 });
    expect(s.truncated).toBe(true);
    expect(s.observations.map((o) => o.date)).toEqual(["2021-10", "2021-11", "2021-12"]);
  });
});

describe("computeStats", () => {
  it("computes change, yoy, min, max, mean", () => {
    const [s] = getObservations(db, { seriesIds: ["LNS14000000"], start: "2020-01", end: "2021-04" });
    const st = computeStats(s.observations);
    expect(st.latest).toEqual({ date: "2021-04", value: 6.1 });
    expect(st.change).toBe(2.6);
    expect(st.max).toEqual({ date: "2020-04", value: 14.8 });
    expect(st.yoy).toEqual({ date: "2021-04", previous_date: "2020-04", change: -8.7, pct_change: -58.78 });
    expect(st.count).toBe(16);
  });

  it("ignores null values and handles empty input", () => {
    expect(computeStats([])).toEqual({ count: 0 });
    const st = computeStats([
      { date: "2020-01", year: 2020, period: "M01", value: null },
      { date: "2020-02", year: 2020, period: "M02", value: 5 },
    ]);
    expect(st.count).toBe(1);
  });
});
