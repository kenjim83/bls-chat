import { tool } from "ai";
import type Database from "better-sqlite3";
import { z } from "zod";
import { DIMENSION_LABELS } from "@/server/bls/files";
import {
  computeStats,
  getObservations,
  getSeriesInfo,
  listDimensions,
  listDimensionValues,
  searchSeries,
  STAT_METRICS,
} from "@/server/bls/queries";

type Log = (event: { tool: string; ms: number; rows?: number; error?: string }) => void;

const seriesId = z
  .string()
  .regex(/^LN[SU][0-9A-Z]{5,20}$/, "Series IDs look like LNS14000000 or LNU04000000");

const dateBound = z
  .string()
  .regex(/^\d{4}(-\d{2}|-?Q[1-4])?$/i, "Use YYYY, YYYY-MM or YYYY-Qn")
  .describe("Inclusive bound: YYYY, YYYY-MM or YYYY-Qn");

const frequency = z
  .enum(["monthly", "quarterly", "annual"])
  .describe(
    "Defaults to the series' native frequency. 'annual' returns annual averages (M13/A01); " +
      "annual averages of monthly data exist only on not-seasonally-adjusted (LNU) series.",
  );

/**
 * Tools the agent uses to answer from the BLS LN database. All read-only.
 * Errors are returned to the model as `{ error }` rather than thrown, so it can recover.
 */
export function createBlsTools(db: Database.Database, log: Log = () => {}) {
  const run = <T>(name: string, fn: () => T, count?: (r: T) => number) => {
    const t0 = performance.now();
    try {
      const result = fn();
      log({ tool: name, ms: Math.round(performance.now() - t0), rows: count?.(result) });
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log({ tool: name, ms: Math.round(performance.now() - t0), error: message });
      return { error: message };
    }
  };

  return {
    search_series: tool({
      description:
        "Find BLS CPS (LN) series by keywords and optional filters. Series IDs cannot be decoded, so " +
        "always search before fetching data. Matches series titles and the text of their attributes " +
        "(e.g. 'unemployment rate women 25 to 54', 'participation rate black'). Results favour the " +
        "shortest/most general titles. Use filters with codes from list_dimension_values for precision.",
      inputSchema: z.object({
        query: z.string().max(200).optional().describe("Keywords, e.g. 'unemployment rate women'"),
        seasonal: z.enum(["S", "U"]).optional().describe("S = seasonally adjusted, U = not adjusted"),
        periodicity: z.enum(["M", "Q", "A"]).optional().describe("M monthly, Q quarterly, A annual"),
        filters: z
          .record(z.string(), z.string())
          .optional()
          .describe("Dimension → code, e.g. {\"sexs\":\"2\",\"ages\":\"48\"}"),
        limit: z.number().int().min(1).max(25).optional(),
      }),
      execute: async (input) =>
        run(
          "search_series",
          () => {
            const results = searchSeries(db, { ...input, limit: input.limit ?? 15 });
            return { count: results.length, results };
          },
          (r) => r.count,
        ),
    }),

    list_dimension_values: tool({
      description:
        "List the codes for a series attribute (dimension) such as sexs, ages, race, education, " +
        "lfst (labor force status), occupation, indy (industry). Call without a dimension to list " +
        "available dimensions.",
      inputSchema: z.object({
        dimension: z.string().optional().describe("Dimension name, e.g. 'ages'"),
        query: z.string().max(100).optional().describe("Optional text filter, e.g. 'women'"),
      }),
      execute: async ({ dimension, query }) =>
        run("list_dimension_values", () => {
          if (!dimension) return { dimensions: listDimensions(db) };
          return {
            dimension,
            label: DIMENSION_LABELS[dimension] ?? dimension,
            values: listDimensionValues(db, dimension, query),
          };
        }),
    }),

    get_series_info: tool({
      description:
        "Get full metadata for series: title, seasonal adjustment, frequency, decoded attributes " +
        "(age, sex, race, …), coverage dates and footnotes.",
      inputSchema: z.object({ series_ids: z.array(seriesId).min(1).max(10) }),
      execute: async ({ series_ids }) =>
        run(
          "get_series_info",
          () => {
            const info = getSeriesInfo(db, series_ids);
            const missing = series_ids.filter((id) => !info.some((i) => i.series_id === id));
            return { series: info, ...(missing.length ? { unknown_ids: missing } : {}) };
          },
          (r) => r.series.length,
        ),
    }),

    get_observations: tool({
      description:
        "Fetch data values for up to 6 series. Values are thousands of persons for levels, or percent " +
        "for rates/ratios. Returns at most 600 points per series (most recent kept, `truncated` set). " +
        "Use a narrow date range when possible.",
      inputSchema: z.object({
        series_ids: z.array(seriesId).min(1).max(6),
        start: dateBound.optional(),
        end: dateBound.optional(),
        frequency: frequency.optional(),
      }),
      execute: async ({ series_ids, start, end, frequency }) =>
        run(
          "get_observations",
          () => ({ series: getObservations(db, { seriesIds: series_ids, start, end, frequency }) }),
          (r) => r.series.reduce((n, s) => n + s.observations.length, 0),
        ),
    }),

    compute_stats: tool({
      description:
        "Compute statistics for one series over a range, in code (never do this arithmetic yourself): " +
        "latest value, change and % change from the first to the last point, year-over-year change of " +
        "the latest point, min, max, mean.",
      inputSchema: z.object({
        series_id: seriesId,
        start: dateBound.optional(),
        end: dateBound.optional(),
        frequency: frequency.optional(),
        metrics: z.array(z.enum(STAT_METRICS)).min(1).optional(),
      }),
      execute: async ({ series_id, start, end, frequency, metrics }) =>
        run("compute_stats", () => {
          const [s] = getObservations(db, {
            seriesIds: [series_id],
            start,
            end,
            frequency,
            maxPoints: 100_000,
          });
          return {
            series_id,
            title: s.title,
            frequency: s.frequency,
            ...(s.note ? { note: s.note } : {}),
            stats: computeStats(s.observations, metrics ?? STAT_METRICS),
          };
        }),
    }),

    show_chart: tool({
      description:
        "Display a chart to the user (rendered in the chat UI). Use for trends over time or comparisons. " +
        "All series should share a unit (e.g. all rates in percent). The chart data is not echoed back " +
        "in full; describe the key points in your answer.",
      inputSchema: z.object({
        title: z.string().max(120),
        series_ids: z.array(seriesId).min(1).max(6),
        start: dateBound.optional(),
        end: dateBound.optional(),
        frequency: frequency.optional(),
        kind: z.enum(["line", "bar"]).default("line"),
        unit: z.string().max(40).optional().describe("Axis unit, e.g. 'percent' or 'thousands'"),
      }),
      execute: async ({ title, series_ids, start, end, frequency, kind, unit }) =>
        run(
          "show_chart",
          () => {
            const series = getObservations(db, { seriesIds: series_ids, start, end, frequency });
            const byDate = new Map<string, Record<string, string | number | null>>();
            for (const s of series) {
              for (const o of s.observations) {
                const row = byDate.get(o.date) ?? { date: o.date };
                row[s.series_id] = o.value;
                byDate.set(o.date, row);
              }
            }
            const points = [...byDate.values()].sort((a, b) =>
              String(a.date).localeCompare(String(b.date)),
            );
            return {
              title,
              kind,
              unit: unit ?? null,
              series: series.map((s) => ({
                id: s.series_id,
                title: s.title,
                ...(s.note ? { note: s.note } : {}),
              })),
              points,
            };
          },
          (r) => r.points.length,
        ),
      // The model only needs to know the chart was shown, not every data point again.
      toModelOutput: ({ output }) => {
        if ("error" in output) return { type: "json", value: output };
        const first = output.points[0]?.date;
        const last = output.points[output.points.length - 1]?.date;
        return {
          type: "json",
          value: {
            shown: true,
            points: output.points.length,
            range: first ? `${first} to ${last}` : "no data",
            series: output.series,
          },
        };
      },
    }),
  };
}

export type BlsTools = ReturnType<typeof createBlsTools>;
