import type Database from "better-sqlite3";
import { DIMENSION_LABELS } from "./files";
import { boundKey, formatPeriod, type Frequency, periodKey, periodsFor } from "./periods";

type DB = Database.Database;

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------

export function getImportMeta(db: DB): Record<string, string> {
  const rows = db.prepare(`SELECT key, value FROM import_meta`).all() as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** Dimension names that exist as filterable columns on `series` (e.g. "ages", "sexs"). */
export function listDimensions(db: DB): { name: string; label: string }[] {
  const meta = getImportMeta(db);
  const cols: string[] = meta.dimension_columns ? JSON.parse(meta.dimension_columns) : [];
  return cols
    .map((c) => c.replace(/_code$/, ""))
    .map((name) => ({ name, label: DIMENSION_LABELS[name] ?? name }));
}

export function listDimensionValues(
  db: DB,
  dimension: string,
  query?: string,
  limit = 100,
): { code: string; text: string }[] {
  const params: unknown[] = [dimension];
  let sql = `SELECT code, text FROM dimension WHERE dimension = ?`;
  if (query?.trim()) {
    sql += ` AND (text LIKE ? OR code = ?)`;
    params.push(`%${query.trim()}%`, query.trim());
  }
  sql += ` ORDER BY code LIMIT ?`;
  params.push(limit);
  return db.prepare(sql).all(...params) as { code: string; text: string }[];
}

// ---------------------------------------------------------------------------
// Series search
// ---------------------------------------------------------------------------

export interface SeriesSummary {
  series_id: string;
  title: string;
  seasonal: "S" | "U" | string;
  periodicity: string | null;
  begin: string | null;
  end: string | null;
}

export interface SearchOptions {
  query?: string;
  seasonal?: "S" | "U";
  periodicity?: "M" | "Q" | "A";
  /** dimension name → code, e.g. { sexs: "2", race: "03" } */
  filters?: Record<string, string>;
  limit?: number;
}

/** Turn free text into a safe FTS5 query: each word becomes a quoted prefix term. */
export function toFtsQuery(text: string, op: "AND" | "OR"): string | null {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'\s-]/gu, " ")
    .split(/[\s-]+/)
    .map((w) => w.replace(/'/g, ""))
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
  if (!words.length) return null;
  return words.map((w) => `"${w}"*`).join(` ${op} `);
}

/** bm25 scores are negative (lower is better); each narrowing attribute adds this penalty. */
const SPECIFICITY_WEIGHT = 1.5;

const STOP_WORDS = new Set(["the", "of", "for", "and", "in", "a", "an", "to", "by", "with", "what", "is", "us", "total"]);

export function searchSeries(db: DB, opts: SearchOptions): SeriesSummary[] {
  const limit = Math.min(Math.max(opts.limit ?? 15, 1), 50);
  const dimCols = new Set(listDimensions(db).map((d) => d.name));
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts.seasonal) {
    where.push(`s.seasonal = ?`);
    params.push(opts.seasonal);
  }
  if (opts.periodicity) {
    where.push(`s.periodicity = ?`);
    params.push(opts.periodicity);
  }
  for (const [dim, code] of Object.entries(opts.filters ?? {})) {
    if (!dimCols.has(dim)) throw new Error(`Unknown dimension "${dim}". Known: ${[...dimCols].join(", ")}`);
    where.push(`s.${dim}_code = ?`); // dim is validated against the known column list above
    params.push(code);
  }

  const select = `SELECT s.series_id, s.title, s.seasonal, s.periodicity,
      s.begin_year, s.begin_period, s.end_year, s.end_period`;

  const run = (fts: string | null) => {
    if (fts) {
      const sql = `${select}
        FROM series_fts f JOIN series s ON s.series_id = f.series_id
        WHERE series_fts MATCH ? ${where.length ? `AND ${where.join(" AND ")}` : ""}
        ORDER BY bm25(series_fts, 0.0, 10.0, 2.0) + s.specificity * ${SPECIFICITY_WEIGHT},
          length(s.title), s.series_id
        LIMIT ?`;
      return db.prepare(sql).all(fts, ...params, limit);
    }
    const sql = `${select} FROM series s
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY s.specificity, length(s.title), s.series_id LIMIT ?`;
    return db.prepare(sql).all(...params, limit);
  };

  let rows: unknown[];
  if (opts.query?.trim()) {
    rows = run(toFtsQuery(opts.query, "AND"));
    if (rows.length === 0) rows = run(toFtsQuery(opts.query, "OR"));
  } else {
    rows = run(null);
  }
  return (rows as RawSeries[]).map(toSummary);
}

interface RawSeries {
  series_id: string;
  title: string;
  seasonal: string;
  periodicity: string | null;
  begin_year: number | null;
  begin_period: string | null;
  end_year: number | null;
  end_period: string | null;
}

function toSummary(r: RawSeries): SeriesSummary {
  return {
    series_id: r.series_id,
    title: r.title,
    seasonal: r.seasonal,
    periodicity: r.periodicity,
    begin: r.begin_year && r.begin_period ? formatPeriod(r.begin_year, r.begin_period) : null,
    end: r.end_year && r.end_period ? formatPeriod(r.end_year, r.end_period) : null,
  };
}

// ---------------------------------------------------------------------------
// Series details
// ---------------------------------------------------------------------------

export interface SeriesInfo extends SeriesSummary {
  seasonal_adjustment: string;
  frequency: string;
  /** Only dimensions that narrow the population (codes other than the "all" value are kept too). */
  attributes: { dimension: string; label: string; code: string; text: string }[];
  footnotes: { code: string; text: string }[];
}

export function getSeriesInfo(db: DB, seriesIds: string[]): SeriesInfo[] {
  if (!seriesIds.length) return [];
  const rows = db
    .prepare(
      `SELECT * FROM series WHERE series_id IN (${seriesIds.map(() => "?").join(",")})`,
    )
    .all(...seriesIds) as (RawSeries & { dims: string; footnotes: string | null })[];
  const dimText = db.prepare(`SELECT text FROM dimension WHERE dimension = ? AND code = ?`);
  const text = (dim: string, code: string) =>
    (dimText.get(dim, code) as { text: string } | undefined)?.text;

  const byId = new Map(rows.map((r) => [r.series_id, r]));
  return seriesIds
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .map((r) => {
      const dims = JSON.parse(r.dims) as Record<string, string>;
      const attributes = Object.entries(dims)
        .filter(([, code]) => code !== "")
        .map(([dimension, code]) => ({
          dimension,
          label: DIMENSION_LABELS[dimension] ?? dimension,
          code,
          text: text(dimension, code) ?? code,
        }));
      const footnotes = (r.footnotes ?? "")
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((code) => ({ code, text: text("footnote", code) ?? code }));
      return {
        ...toSummary(r),
        seasonal_adjustment: text("seasonal", r.seasonal) ?? r.seasonal,
        frequency: (r.periodicity && text("periodicity", r.periodicity)) ?? r.periodicity ?? "unknown",
        attributes,
        footnotes,
      };
    });
}

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------

export interface Observation {
  date: string;
  year: number;
  period: string;
  value: number | null;
  footnotes?: string;
}

export interface SeriesObservations {
  series_id: string;
  title: string;
  seasonal: string;
  frequency: Frequency;
  observations: Observation[];
  truncated: boolean;
  note?: string;
}

export interface ObservationOptions {
  seriesIds: string[];
  start?: string;
  end?: string;
  /** Defaults to the series' native periodicity. */
  frequency?: Frequency;
  /** Max points per series; keeps the most recent. */
  maxPoints?: number;
}

const NATIVE_FREQUENCY: Record<string, Frequency> = { M: "monthly", Q: "quarterly", A: "annual" };

export function getObservations(db: DB, opts: ObservationOptions): SeriesObservations[] {
  const maxPoints = opts.maxPoints ?? 600;
  const startKey = opts.start ? boundKey(opts.start, "start") : -Infinity;
  const endKey = opts.end ? boundKey(opts.end, "end") : Infinity;
  const seriesStmt = db.prepare(
    `SELECT series_id, title, seasonal, periodicity FROM series WHERE series_id = ?`,
  );

  return opts.seriesIds.map((id): SeriesObservations => {
    const s = seriesStmt.get(id) as
      | { series_id: string; title: string; seasonal: string; periodicity: string | null }
      | undefined;
    if (!s) {
      return {
        series_id: id,
        title: "",
        seasonal: "",
        frequency: opts.frequency ?? "monthly",
        observations: [],
        truncated: false,
        note: `Unknown series ID ${id}. Use search_series to find valid IDs.`,
      };
    }
    const frequency = opts.frequency ?? NATIVE_FREQUENCY[s.periodicity ?? "M"] ?? "monthly";
    const periods = periodsFor(frequency);
    const rows = db
      .prepare(
        `SELECT year, period, value, footnotes FROM observation
         WHERE series_id = ? AND period IN (${periods.map(() => "?").join(",")})
         ORDER BY year, period`,
      )
      .all(id, ...periods) as { year: number; period: string; value: number | null; footnotes: string | null }[];

    let observations = rows
      .filter((r) => {
        const k = periodKey(r.year, r.period);
        return k >= startKey && k <= endKey;
      })
      .map((r) => ({
        date: formatPeriod(r.year, r.period),
        year: r.year,
        period: r.period,
        value: r.value,
        ...(r.footnotes ? { footnotes: r.footnotes } : {}),
      }));

    const truncated = observations.length > maxPoints;
    if (truncated) observations = observations.slice(-maxPoints);

    let note: string | undefined;
    if (rows.length === 0) {
      note =
        `Series ${id} has no ${frequency} values (its native frequency is ` +
        `${NATIVE_FREQUENCY[s.periodicity ?? ""] ?? "unknown"}).` +
        (frequency === "quarterly"
          ? " Quarterly averages are published as separate series; search for them."
          : frequency === "annual" && s.seasonal === "S"
            ? " Annual averages are stored with the not seasonally adjusted (LNU) series."
            : "");
    } else if (observations.length === 0) {
      note = `No ${frequency} values for ${id} in the requested range.`;
    }

    return {
      series_id: id,
      title: s.title,
      seasonal: s.seasonal,
      frequency,
      observations,
      truncated,
      ...(note ? { note } : {}),
    };
  });
}

// ---------------------------------------------------------------------------
// Stats (pure)
// ---------------------------------------------------------------------------

export const STAT_METRICS = ["latest", "change", "pct_change", "yoy", "min", "max", "mean"] as const;
export type StatMetric = (typeof STAT_METRICS)[number];

export interface Stats {
  count: number;
  first?: { date: string; value: number };
  latest?: { date: string; value: number };
  change?: number;
  pct_change?: number;
  yoy?: { date: string; previous_date: string; change: number; pct_change: number | null } | null;
  min?: { date: string; value: number };
  max?: { date: string; value: number };
  mean?: number;
}

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export function computeStats(
  observations: Observation[],
  metrics: readonly StatMetric[] = STAT_METRICS,
): Stats {
  const pts = observations.filter((o): o is Observation & { value: number } => o.value !== null);
  const out: Stats = { count: pts.length };
  if (!pts.length) return out;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const want = new Set(metrics);

  if (want.has("latest")) out.latest = { date: last.date, value: last.value };
  if (want.has("change") || want.has("pct_change")) out.first = { date: first.date, value: first.value };
  if (want.has("change")) out.change = round(last.value - first.value);
  if (want.has("pct_change") && first.value !== 0) {
    out.pct_change = round(((last.value - first.value) / Math.abs(first.value)) * 100, 2);
  }
  if (want.has("yoy")) {
    const prev = pts.find((p) => p.year === last.year - 1 && p.period === last.period);
    out.yoy = prev
      ? {
          date: last.date,
          previous_date: prev.date,
          change: round(last.value - prev.value),
          pct_change: prev.value !== 0 ? round(((last.value - prev.value) / Math.abs(prev.value)) * 100, 2) : null,
        }
      : null;
  }
  if (want.has("min")) {
    const m = pts.reduce((a, b) => (b.value < a.value ? b : a));
    out.min = { date: m.date, value: m.value };
  }
  if (want.has("max")) {
    const m = pts.reduce((a, b) => (b.value > a.value ? b : a));
    out.max = { date: m.date, value: m.value };
  }
  if (want.has("mean")) out.mean = round(pts.reduce((s, p) => s + p.value, 0) / pts.length);
  return out;
}
